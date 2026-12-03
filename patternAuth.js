// ─────────────────────────────────────────────────────────────────────────────
//  patternAuth.js — Connexion par schéma vérifiée CÔTÉ SERVEUR (Mambo)
//
//  Remplace le mot de passe Firebase calculé dans le navigateur
//  (MB_<schéma>_<3 derniers chiffres>), qui était devinable par n'importe qui.
//
//  Routes :
//    POST /api/auth/pattern-login   { phone, pattern:[1..9] }  → { token }
//    POST /api/auth/pattern-secure  (Bearer) { pattern, purpose } → { token }
//
//  Principe :
//    • le serveur vérifie le schéma (hash scrypt + poivre secret), avec blocage
//      progressif par numéro et limite par IP ;
//    • s'il est correct il renvoie un jeton Firebase (signInWithCustomToken) ;
//    • comptes existants : 1re connexion = vérification avec l'ancien calcul
//      (via l'API Firebase), puis migration automatique : hash serveur + mot de
//      passe Firebase remplacé par un aléatoire que personne ne connaît.
//
//  Collections (fermées aux clients — absentes des règles Firestore) :
//    auth_pattern/{uid}      { hash, salt, v, migratedAt, updatedAt }
//    auth_throttle/{clé}     { fails, lockUntil, lastFailMs }
//
//  Variables d'environnement :
//    PATTERN_SECRET        (obligatoire, ≥ 32 car. aléatoires ; sinon VERIFY_SECRET)
//    FIREBASE_WEB_API_KEY  (obligatoire pour migrer les anciens comptes : "apiKey"
//                           de la config Firebase web)
//    FIREBASE_WEB_REFERER  (optionnel : si la clé est restreinte par domaine,
//                           ex. https://mambo-xxx.web.app)
//    ADMIN_EMAIL, ADMIN_UIDS (optionnel, séparés par des virgules) : comptes
//                           interdits en connexion par schéma
// ─────────────────────────────────────────────────────────────────────────────
import crypto from "crypto";
import { promisify } from "util";
import rateLimit from "express-rate-limit";

const scrypt = promisify(crypto.scrypt);

const DEFAULT_ADMIN_UIDS = [
  "6XIPRk6rpNNU12WpRo3HyZOc0jv1",
  "YT7lAWtsxmcERcHhJiXt4RKb6R93",
];

const HOUR = 3600 * 1000;
// Palier de blocage : 5 échecs → 5 min, 10 → 30 min, 15 → 2 h, 20+ → 6 h
const LOCK_TIERS = [0, 5 * 60 * 1000, 30 * 60 * 1000, 2 * HOUR, 6 * HOUR];

export function normPhone(input) {
  if (typeof input !== "string" && typeof input !== "number") return null;
  let d = String(input).replace(/\D/g, "");
  if (d.startsWith("225") && d.length > 10) d = d.slice(3);
  if (d.length === 9) d = "0" + d;
  d = d.slice(-10);
  return /^\d{10}$/.test(d) ? d : null;
}

export function normPattern(input, minLen = 3) {
  if (!Array.isArray(input)) return null;
  if (input.length < minLen || input.length > 9) return null;
  const seen = new Set();
  for (const n of input) {
    if (!Number.isInteger(n) || n < 1 || n > 9 || seen.has(n)) return null;
    seen.add(n);
  }
  return input.join("");
}

const WELCOME_BONUS_ROLES = ["livreur", "livreur-externe"];
const WELCOME_BONUS_JETONS = 3000;

export function registerPatternAuth(app, { admin, db, verifyFirebaseToken, logger = console }) {
  const SECRET = process.env.PATTERN_SECRET || process.env.VERIFY_SECRET || "";
  const WEB_API_KEY = process.env.FIREBASE_WEB_API_KEY || "";
  const WEB_REFERER = process.env.FIREBASE_WEB_REFERER || "";
  const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || "ydouagoury@gmail.com").toLowerCase();
  const ADMIN_UIDS = new Set(
    (process.env.ADMIN_UIDS ? process.env.ADMIN_UIDS.split(",") : DEFAULT_ADMIN_UIDS)
      .map((s) => s.trim())
      .filter(Boolean)
  );

  if (!SECRET || SECRET.length < 16) {
    logger.warn("⚠️ patternAuth : PATTERN_SECRET absent → /api/auth/pattern-* désactivées (503).");
  }
  if (!WEB_API_KEY) {
    logger.warn("⚠️ patternAuth : FIREBASE_WEB_API_KEY absent → migration des anciens comptes impossible.");
  }

  const FieldValue = admin.firestore.FieldValue;
  const now = () => Date.now();
  const enabled = () => !!SECRET && SECRET.length >= 16;

  // ── Hash du schéma (scrypt + poivre HMAC, lié au uid) ──────────────────────
  async function hashPattern(patternStr, uid, saltHex) {
    const pre = crypto.createHmac("sha256", SECRET).update(`pattern:${uid}:${patternStr}`).digest("hex");
    const buf = await scrypt(pre, Buffer.from(saltHex, "hex"), 32, { N: 16384, r: 8, p: 1 });
    return buf.toString("hex");
  }

  async function checkHash(patternStr, uid, stored) {
    const h = await hashPattern(patternStr, uid, stored.salt);
    const a = Buffer.from(h, "hex");
    const b = Buffer.from(String(stored.hash || ""), "hex");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  async function dummyWork() {
    try {
      await hashPattern("00000", "dummy", "00".repeat(16));
    } catch (_) {}
  }

  // ── Blocage progressif ─────────────────────────────────────────────────────
  const throttleRef = (key) => db.collection("auth_throttle").doc(key);

  async function getLockUntil(key) {
    const s = await throttleRef(key).get();
    if (!s.exists) return 0;
    const lu = Number(s.data().lockUntil || 0);
    return lu > now() ? lu : 0;
  }

  async function recordFailure(key) {
    const ref = throttleRef(key);
    let lockUntil = 0;
    await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      const d = s.exists ? s.data() : {};
      const stale = d.lastFailMs && now() - d.lastFailMs > 24 * HOUR;
      let fails = stale ? 0 : Number(d.fails || 0);
      fails += 1;
      lockUntil = Number(d.lockUntil || 0) > now() ? Number(d.lockUntil) : 0;
      if (fails >= 5 && fails % 5 === 0) {
        const tier = fails >= 20 ? 4 : fails >= 15 ? 3 : fails >= 10 ? 2 : 1;
        lockUntil = now() + LOCK_TIERS[tier];
      }
      tx.set(ref, { fails, lockUntil, lastFailMs: now() });
    });
    return lockUntil;
  }

  async function clearThrottle(key) {
    try {
      await throttleRef(key).delete();
    } catch (_) {}
  }

  function sendLocked(res, lockUntil) {
    const retryAfterSec = Math.max(1, Math.ceil((lockUntil - now()) / 1000));
    res.set("Retry-After", String(retryAfterSec));
    return res.status(429).json({ error: "locked", retryAfterSec });
  }

  async function deny(res, key) {
    const lu = await recordFailure(key);
    if (lu > now()) return sendLocked(res, lu);
    return res.status(401).json({ error: "invalid_credentials" });
  }

  // Comptes sans phoneIndex (anciens coursiers, etc.) : on retrouve le compte Auth
  // via l'email technique historique. La cohérence numéro/profil est revérifiée ensuite.
  const TECH_DOMAINS = ["livraison-moto.firebaseapp.com", "mambo.client", "mambo.pro", "mambo.store", "mambo.coursier"];
  async function findUidByTechnicalEmail(local) {
    const candidates = [
      ...TECH_DOMAINS.map((d) => `${local}@${d}`),
      `225${local}@livraison-moto.firebaseapp.com`,
    ];
    for (const email of candidates) {
      try {
        const r = await admin.auth().getUserByEmail(email);
        if (r?.uid) return r.uid;
      } catch (_) {}
    }
    return null;
  }

  // ── Comptes interdits (admins) ─────────────────────────────────────────────
  const isAdminAccount = (uid, email, role) =>
    ADMIN_UIDS.has(uid) ||
    (email && String(email).toLowerCase() === ADMIN_EMAIL) ||
    String(role || "").toLowerCase() === "admin";

  const isBanned = (d) => !!(d && (d.banned === true || d.isBanned === true));

  // ── Vérification de l'ANCIEN mot de passe (comptes non migrés) ─────────────
  async function legacyVerify(email, local, patternStr) {
    if (!WEB_API_KEY || !email) return { ok: false, unavailable: !WEB_API_KEY };
    const password = `MB_${patternStr}_${local.slice(-3)}`;
    try {
      const r = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(WEB_API_KEY)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(WEB_REFERER ? { Referer: WEB_REFERER } : {}) },
          body: JSON.stringify({ email, password, returnSecureToken: false }),
        }
      );
      if (r.ok) return { ok: true };
      const j = await r.json().catch(() => ({}));
      const msg = String(j?.error?.message || "");
      if (/INVALID_PASSWORD|INVALID_LOGIN_CREDENTIALS|EMAIL_NOT_FOUND|MISSING_PASSWORD|USER_DISABLED/.test(msg)) {
        return { ok: false };
      }
      logger.error("patternAuth legacyVerify réponse inattendue :", msg || r.status);
      return { ok: false, unavailable: true };
    } catch (e) {
      logger.error("patternAuth legacyVerify :", e.message);
      return { ok: false, unavailable: true };
    }
  }

  // ── Enregistre le hash + remplace le mot de passe Firebase par un aléatoire ─
  async function storePattern(uid, patternStr, source) {
    const salt = crypto.randomBytes(16).toString("hex");
    const hash = await hashPattern(patternStr, uid, salt);
    await db.collection("auth_pattern").doc(uid).set({
      hash,
      salt,
      v: 1,
      source,
      migratedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    try {
      await admin.auth().updateUser(uid, { password: crypto.randomBytes(32).toString("hex") });
    } catch (e) {
      // Pas bloquant : le hash serveur est enregistré, on réessaiera à la prochaine connexion.
      logger.error("patternAuth updateUser (mot de passe aléatoire) :", e.message);
    }
  }

  const ipLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "too_many_requests" },
  });

  // ═══════════════════════════════════════════════════════════════════════════
  //  POST /api/auth/pattern-login
  // ═══════════════════════════════════════════════════════════════════════════
  app.post("/api/auth/pattern-login", ipLimiter, async (req, res) => {
    try {
      if (!enabled()) return res.status(503).json({ error: "unavailable" });

      const local = normPhone(req.body?.phone);
      const patternStr = normPattern(req.body?.pattern, 3);
      if (!local || !patternStr) return res.status(400).json({ error: "bad_request" });

      const phoneKey = `p_225${local}`;
      const lockedUntil = await getLockUntil(phoneKey);
      if (lockedUntil) return sendLocked(res, lockedUntil);

      // 1) uid via phoneIndex (le client ne peut plus l'écraser, cf. règles)
      const idx = await db.collection("phoneIndex").doc(`225${local}`).get();
      let uid = idx.exists ? idx.data()?.uid : null;
      if (!uid || typeof uid !== "string") uid = await findUidByTechnicalEmail(local);
      if (!uid || typeof uid !== "string") {
        await dummyWork();
        return deny(res, phoneKey);
      }

      // 2) cohérence compte Auth / profil / numéro
      let rec;
      try {
        rec = await admin.auth().getUser(uid);
      } catch (_) {
        await dummyWork();
        return deny(res, phoneKey);
      }
      if (rec.disabled) {
        await dummyWork();
        return deny(res, phoneKey);
      }

      const userSnap = await db.collection("users").doc(uid).get();
      const u = userSnap.exists ? userSnap.data() : {};
      const declared = [u.phone, u.telephone, u.telephoneE164, u.phoneNumber].map(normPhone).filter(Boolean);
      if (declared.length && !declared.includes(local)) {
        await dummyWork();
        return deny(res, phoneKey);
      }
      if (isAdminAccount(uid, rec.email, u.role)) {
        await dummyWork();
        return deny(res, phoneKey);
      }

      // 3) vérification du schéma
      let ok = false;
      let migrated = false;
      const paSnap = await db.collection("auth_pattern").doc(uid).get();
      if (paSnap.exists) {
        ok = await checkHash(patternStr, uid, paSnap.data());
      } else {
        const lv = await legacyVerify(rec.email, local, patternStr);
        if (lv.unavailable) return res.status(503).json({ error: "unavailable" });
        if (lv.ok) {
          ok = true;
          migrated = true;
          await storePattern(uid, patternStr, "legacy");
        }
      }
      if (!ok) return deny(res, phoneKey);

      if (isBanned(u)) return res.status(403).json({ error: "account_disabled" });

      await clearThrottle(phoneKey);
      const token = await admin.auth().createCustomToken(uid);
      return res.json({ token, migrated });
    } catch (e) {
      logger.error("❌ /api/auth/pattern-login :", e.message);
      return res.status(500).json({ error: "server_error" });
    }
  });

  // ═══════════════════════════════════════════════════════════════════════════
  //  POST /api/auth/pattern-secure  (utilisateur connecté)
  //  purpose "register" : nouveau compte, schéma ≥ 5 points
  //  purpose "sync"     : compte existant encore sur l'ancien système (≥ 3 points)
  // ═══════════════════════════════════════════════════════════════════════════
  app.post("/api/auth/pattern-secure", verifyFirebaseToken, ipLimiter, async (req, res) => {
    try {
      if (!enabled()) return res.status(503).json({ error: "unavailable" });
      const uid = req.user?.uid;
      if (!uid) return res.status(401).json({ error: "unauthorized" });

      const purpose = req.body?.purpose === "register" ? "register" : "sync";
      const patternStr = normPattern(req.body?.pattern, purpose === "register" ? 5 : 3);
      if (!patternStr) return res.status(400).json({ error: "bad_pattern" });

      const userKey = `u_${uid}`;
      const lockedUntil = await getLockUntil(userKey);
      if (lockedUntil) return sendLocked(res, lockedUntil);

      const rec = await admin.auth().getUser(uid);
      const userSnap = await db.collection("users").doc(uid).get();
      const u = userSnap.exists ? userSnap.data() : {};
      if (rec.disabled || isAdminAccount(uid, rec.email, u.role)) {
        return res.status(403).json({ error: "forbidden" });
      }

      const paSnap = await db.collection("auth_pattern").doc(uid).get();
      if (paSnap.exists) {
        // Déjà sécurisé : on exige le même schéma (idempotent, utile après un changement de numéro)
        const same = await checkHash(patternStr, uid, paSnap.data());
        if (!same) return deny(res, userKey);
        await clearThrottle(userKey);
      } else {
        if (purpose === "sync") {
          // Compte existant pas encore migré : on exige que le schéma soit le bon (ancien calcul)
          const local = [u.telephone, u.phone, u.telephoneE164, u.phoneNumber].map(normPhone).find(Boolean);
          if (!local) return res.status(409).json({ error: "no_phone" });
          const lv = await legacyVerify(rec.email, local, patternStr);
          if (lv.unavailable) return res.status(503).json({ error: "unavailable" });
          if (!lv.ok) return deny(res, userKey);
        }
        await storePattern(uid, patternStr, purpose);

        // Bonus de bienvenue des livreurs : crédité UNE SEULE FOIS par le serveur
        // (les règles Firestore interdisent au client de s'attribuer des jetons).
        if (purpose === "register" && WELCOME_BONUS_ROLES.includes(String(u.role || "").toLowerCase())) {
          try {
            const userRef = db.collection("users").doc(uid);
            await db.runTransaction(async (tx) => {
              const snap = await tx.get(userRef);
              const d = snap.exists ? snap.data() : {};
              if (d.welcomeBonusGranted === true) return;
              tx.update(userRef, {
                jetons: admin.firestore.FieldValue.increment(WELCOME_BONUS_JETONS),
                welcomeBonusGranted: true,
              });
            });
          } catch (bonusErr) {
            logger.warn("⚠️ bonus de bienvenue :", bonusErr.message);
          }
        }
      }

      const token = await admin.auth().createCustomToken(uid);
      return res.json({ token });
    } catch (e) {
      logger.error("❌ /api/auth/pattern-secure :", e.message);
      return res.status(500).json({ error: "server_error" });
    }
  });
}