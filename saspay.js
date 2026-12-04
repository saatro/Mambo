// ═══════════════════════════════════════════════════════════════════════════
//  saspay.js — Paiement des commandes par SasPay (checkout hébergé)
//
//  Routes :
//    POST /api/payments/saspay/init     (connecté)  → crée la session de paiement, renvoie checkout_url
//    POST /api/payments/saspay/verify   (connecté)  → revérifie une session (bouton « j'ai payé »)
//    POST /api/webhook/saspay           (SasPay)    → notification signée (HMAC-SHA256)
//
//  Principes de sécurité :
//    • Le MONTANT est recalculé côté serveur à partir des commandes (le montant envoyé par le
//      navigateur est ignoré). Chaque commande doit appartenir à l'utilisateur connecté.
//    • Une commande n'est marquée payée qu'après relecture chez SasPay
//      (statut de la session + GET /payments/{id}/verify/ avec montant identique).
//    • Le webhook n'est qu'un déclencheur : même sans lui, un balayage périodique des
//      sessions en attente valide les paiements (aucune dépendance au secret du webhook).
//    • Validation idempotente (transaction Firestore) : un paiement ne valide jamais deux fois.
//
//  Variables d'environnement :
//    SASPAY_API_KEY          clé secrète (sk_live_… / sk_test_…)           [obligatoire]
//    SASPAY_WEBHOOK_SECRET   signing_secret du webhook (tableau de bord)   [recommandé]
//    SASPAY_API_URL          défaut https://api.saspay.me/api/v1
//    SASPAY_RETURN_URL       page affichée après paiement réussi (optionnel)
// ═══════════════════════════════════════════════════════════════════════════
import crypto from "crypto";
import rateLimit from "express-rate-limit";

const SESSIONS = "saspay_sessions";
const PAYABLE_STATUSES = ["en_attente_paiement"]; // état d'une commande en attente de paiement
const PAID_ORDER_STATUS = "en_attente_coursier"; // état après paiement (écouté par le panier)
const SESSION_REUSE_MS = 20 * 60 * 1000;
const SESSION_EXPIRE_MS = 24 * 60 * 60 * 1000;
const WEBHOOK_TOLERANCE_S = 5 * 60;

// ───────────────────────── fonctions pures (testables) ─────────────────────────

export function verifyWebhookSignature({ rawBody, signature, timestamp, secret, nowMs = Date.now() }) {
  if (!secret || !rawBody || !signature || !timestamp) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(Math.floor(nowMs / 1000) - ts) > WEBHOOK_TOLERANCE_S) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(String(signature).trim().toLowerCase(), "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export const toDecimalString = (n) => Number(n).toFixed(2);

export function sameAmount(a, b) {
  const x = Number(a);
  const y = Number(b);
  return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) < 0.5;
}

const digits = (v) => String(v || "").replace(/\D/g, "");

// ───────────────────────────────── module ─────────────────────────────────────

export function registerSaspay(app, { admin, db, verifyFirebaseToken, logger = console }) {
  const API_KEY = () => process.env.SASPAY_API_KEY || "";
  const API_URL = () => (process.env.SASPAY_API_URL || "https://api.saspay.me/api/v1").replace(/\/+$/, "");
  const WEBHOOK_SECRET = () => process.env.SASPAY_WEBHOOK_SECRET || "";
  const ts = () => admin.firestore.FieldValue.serverTimestamp();

  if (!API_KEY()) logger.warn("⚠️ SasPay : SASPAY_API_KEY absent → paiements en ligne indisponibles.");
  if (!WEBHOOK_SECRET()) {
    logger.warn("⚠️ SasPay : SASPAY_WEBHOOK_SECRET absent → webhook refusé ; la validation passe par le balayage périodique.");
  }

  // ── appel API SasPay ──
  async function saspayFetch(path, { method = "GET", body } = {}) {
    const res = await fetch(`${API_URL()}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${API_KEY()}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    let json = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch (_) {
      json = { raw: text.slice(0, 300) };
    }
    return { ok: res.ok, status: res.status, json };
  }

  // la plupart des réponses sont enveloppées : { success, data, code }
  const unwrap = (json) => (json && typeof json === "object" && json.data && typeof json.data === "object" ? json.data : json);

  // ── validation d'une session payée (idempotente) ──
  async function finalizeSession(sessionId, transactionId) {
    const sessionRef = db.collection(SESSIONS).doc(sessionId);
    return db.runTransaction(async (tx) => {
      const sSnap = await tx.get(sessionRef);
      if (!sSnap.exists) return { done: false, reason: "unknown_session" };
      const s = sSnap.data();
      if (s.status === "paid") return { done: true, already: true };

      const orderRefs = (s.orderIds || []).map((id) => db.collection("orders").doc(id));
      const orderSnaps = [];
      for (const r of orderRefs) orderSnaps.push(await tx.get(r));

      for (const o of orderSnaps) {
        if (!o.exists) return { done: false, reason: "order_missing" };
        const d = o.data();
        if (d.userId !== s.uid) return { done: false, reason: "owner_mismatch" };
      }

      orderSnaps.forEach((o, i) => {
        const d = o.data();
        if (!PAYABLE_STATUSES.includes(d.status)) return; // déjà traitée (ex. validée par un autre canal)
        tx.update(orderRefs[i], {
          status: PAID_ORDER_STATUS,
          paymentStatus: "payment_validated",
          paymentMethod: "saspay",
          saspaySessionId: sessionId,
          saspayTransactionId: transactionId || null,
          paidAt: ts(),
          updatedAt: ts(),
        });
      });
      tx.update(sessionRef, {
        status: "paid",
        transactionId: transactionId || null,
        paidAt: ts(),
        updatedAt: ts(),
      });
      return { done: true };
    });
  }

  // ── relecture d'une session chez SasPay puis validation ──
  async function reconcileSession(sessionDoc) {
    const s = sessionDoc.data();
    if (s.status !== "pending") return { status: s.status };

    const st = await saspayFetch(`/checkout-sessions/${encodeURIComponent(sessionDoc.id)}/status/`);
    if (!st.ok) return { status: "pending", note: `status_http_${st.status}` };
    const info = unwrap(st.json);
    const sessionStatus = String(info.status || "").toUpperCase();
    const txStatus = String(info.transaction_status || "").toUpperCase();
    const txId = info.transaction_id || null;

    if (["FAILED", "CANCELLED", "EXPIRED"].includes(sessionStatus)) {
      await sessionDoc.ref.update({ status: sessionStatus.toLowerCase(), updatedAt: ts() });
      return { status: sessionStatus.toLowerCase() };
    }
    if (sessionStatus !== "PAID" || txStatus !== "SUCCESS" || !txId) return { status: "pending" };

    // second contrôle : la transaction elle-même, montant compris
    const v = await saspayFetch(`/payments/${encodeURIComponent(txId)}/verify/`);
    if (!v.ok) return { status: "pending", note: `verify_http_${v.status}` };
    const tx = unwrap(v.json);
    if (String(tx.status || "").toUpperCase() !== "SUCCESS") return { status: "pending" };
    const paid = tx.requested_amount ?? tx.net_amount;
    if (!sameAmount(paid, s.amount)) {
      logger.error(`❌ SasPay : montant incohérent (session ${sessionDoc.id}) attendu=${s.amount} reçu=${paid}`);
      await sessionDoc.ref.update({ status: "amount_mismatch", paidAmountReported: String(paid), updatedAt: ts() });
      return { status: "amount_mismatch" };
    }

    const r = await finalizeSession(sessionDoc.id, txId);
    return { status: r.done ? "paid" : "pending", note: r.reason };
  }

  async function sweepPending() {
    if (!API_KEY()) return;
    try {
      const snap = await db.collection(SESSIONS).where("status", "==", "pending").limit(40).get();
      const now = Date.now();
      for (const d of snap.docs) {
        const created = d.data().createdAtMs || 0;
        if (created && now - created > SESSION_EXPIRE_MS) {
          await d.ref.update({ status: "expired", updatedAt: ts() });
          continue;
        }
        try {
          await reconcileSession(d);
        } catch (e) {
          logger.warn(`⚠️ SasPay balayage ${d.id} :`, e.message);
        }
      }
    } catch (e) {
      logger.warn("⚠️ SasPay balayage :", e.message);
    }
  }
  const sweepTimer = setInterval(sweepPending, 90 * 1000);
  if (typeof sweepTimer.unref === "function") sweepTimer.unref();

  const initLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 12,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: "Trop de tentatives de paiement. Réessayez dans une minute." },
  });

  // ═════════════════════════ POST /api/payments/saspay/init ═════════════════════════
  app.post("/api/payments/saspay/init", verifyFirebaseToken, initLimiter, async (req, res) => {
    try {
      if (!API_KEY()) {
        return res.status(503).json({ success: false, error: "Paiement en ligne momentanément indisponible." });
      }
      const uid = req.user?.uid;
      if (!uid) return res.status(401).json({ success: false, error: "Non autorisé." });

      const rawIds = Array.isArray(req.body?.orderIds) && req.body.orderIds.length
        ? req.body.orderIds
        : [req.body?.orderId];
      const orderIds = [...new Set(rawIds.filter((x) => typeof x === "string" && x.length > 0 && x.length < 100))].slice(0, 10);
      if (!orderIds.length) return res.status(400).json({ success: false, error: "Commande manquante." });

      // 1) commandes : propriétaire, état, montant (recalculé ici)
      let total = 0;
      let firstOrderLabel = "";
      for (const id of orderIds) {
        const o = await db.collection("orders").doc(id).get();
        if (!o.exists) return res.status(404).json({ success: false, error: "Commande introuvable." });
        const d = o.data();
        if (d.userId !== uid) return res.status(403).json({ success: false, error: "Commande non autorisée." });
        if (!PAYABLE_STATUSES.includes(d.status)) {
          return res.status(409).json({ success: false, error: "Cette commande n'est plus en attente de paiement." });
        }
        const amount = Number(d.amount);
        if (!Number.isFinite(amount) || amount <= 0) {
          return res.status(400).json({ success: false, error: "Montant de commande invalide." });
        }
        total += amount;
        if (!firstOrderLabel) firstOrderLabel = d.orderId || id;
      }
      const clientAmount = Number(req.body?.amount);
      if (Number.isFinite(clientAmount) && !sameAmount(clientAmount, total)) {
        logger.warn(`⚠️ SasPay init : montant client ${clientAmount} ≠ montant serveur ${total} (uid ${uid})`);
      }

      // 2) réutiliser une session encore valable pour les mêmes commandes (pas d'Idempotency-Key chez SasPay)
      const orderKey = [...orderIds].sort().join("|");
      const existing = await db.collection(SESSIONS).where("orderKey", "==", orderKey).where("status", "==", "pending").get();
      const now = Date.now();
      for (const d of existing.docs) {
        const s = d.data();
        if (s.uid === uid && sameAmount(s.amount, total) && s.checkoutUrl && now - (s.createdAtMs || 0) < SESSION_REUSE_MS) {
          return res.json({ success: true, reused: true, sessionId: d.id, checkout_url: s.checkoutUrl, checkoutUrl: s.checkoutUrl });
        }
      }

      // 3) nouvelle session de checkout
      const userRecord = await admin.auth().getUser(uid).catch(() => null);
      const email = userRecord?.email || `${uid}@livraison-moto.firebaseapp.com`;
      const phone = digits(req.body?.phone);
      const customerName = String(req.body?.customerName || "Client Mambo").slice(0, 120);

      const payload = {
        amount: toDecimalString(total),
        currency: "XOF",
        description: `Commande Mambo ${firstOrderLabel}${orderIds.length > 1 ? ` (+${orderIds.length - 1})` : ""}`.slice(0, 200),
        customer_email: email,
        customer_name: customerName,
        ...(phone ? { customer_phone: phone.startsWith("225") ? phone : `225${phone.slice(-10)}` } : {}),
        country: "CI",
        ...(process.env.SASPAY_RETURN_URL ? { return_url: process.env.SASPAY_RETURN_URL } : {}),
        metadata: { uid, orderIds, source: "mambo" },
      };

      const r = await saspayFetch("/checkout-sessions/", { method: "POST", body: payload });
      const data = unwrap(r.json);
      const checkoutUrl = data?.checkout_url;
      const sessionId = data?.id;
      if (!r.ok || !checkoutUrl || !sessionId) {
        logger.error(`❌ SasPay init HTTP ${r.status} :`, JSON.stringify(r.json).slice(0, 400));
        const msg = r.status === 401 ? "Configuration du paiement invalide." : "Impossible d'initialiser le paiement. Réessayez.";
        return res.status(502).json({ success: false, error: msg });
      }

      await db.collection(SESSIONS).doc(String(sessionId)).set({
        uid,
        orderIds,
        orderKey,
        amount: toDecimalString(total),
        currency: "XOF",
        checkoutUrl,
        status: "pending",
        createdAt: ts(),
        createdAtMs: now,
        updatedAt: ts(),
      });
      // relie les commandes à la session (information, la validation ne dépend pas de ce champ)
      for (const id of orderIds) {
        await db.collection("orders").doc(id).update({ saspaySessionId: String(sessionId), updatedAt: ts() }).catch(() => {});
      }

      return res.json({ success: true, sessionId: String(sessionId), checkout_url: checkoutUrl, checkoutUrl });
    } catch (e) {
      logger.error("❌ /api/payments/saspay/init :", e.message);
      return res.status(500).json({ success: false, error: "Erreur serveur. Réessayez." });
    }
  });

  // ═════════════════════════ POST /api/payments/saspay/verify ═════════════════════════
  app.post("/api/payments/saspay/verify", verifyFirebaseToken, initLimiter, async (req, res) => {
    try {
      const uid = req.user?.uid;
      const sessionId = String(req.body?.sessionId || "");
      if (!uid || !sessionId) return res.status(400).json({ success: false, error: "Session manquante." });
      const ref = db.collection(SESSIONS).doc(sessionId);
      const snap = await ref.get();
      if (!snap.exists || snap.data().uid !== uid) return res.status(404).json({ success: false, error: "Session introuvable." });
      const out = await reconcileSession(snap);
      return res.json({ success: true, status: out.status });
    } catch (e) {
      logger.error("❌ /api/payments/saspay/verify :", e.message);
      return res.status(500).json({ success: false, error: "Erreur serveur." });
    }
  });

  // ═════════════════════════ POST /api/webhook/saspay ═════════════════════════
  app.get("/api/webhook/saspay", (_req, res) => res.json({ ok: true, message: "Webhook SasPay actif (POST)." }));

  app.post("/api/webhook/saspay", async (req, res) => {
    try {
      const secret = WEBHOOK_SECRET();
      if (!secret) return res.status(503).json({ error: "webhook_not_configured" });
      const ok = verifyWebhookSignature({
        rawBody: req.rawBody,
        signature: req.get("X-Webhook-Signature"),
        timestamp: req.get("X-Webhook-Timestamp"),
        secret,
      });
      if (!ok) {
        logger.warn("⚠️ Webhook SasPay refusé : signature invalide ou expirée.");
        return res.status(403).json({ error: "invalid_signature" });
      }

      const event = String(req.get("X-Webhook-Event") || req.body?.event || "");
      if (event === "webhook.test") return res.status(200).json({ received: true, test: true });

      // Le contenu du webhook ne sert pas à valider : on relit l'état réel chez SasPay.
      if (event.startsWith("transaction.")) await sweepPending();
      return res.status(200).json({ received: true });
    } catch (e) {
      logger.error("❌ /api/webhook/saspay :", e.message);
      return res.status(500).json({ error: "server_error" }); // SasPay réessaiera
    }
  });

  return { sweepPending, reconcileSession, finalizeSession };
}