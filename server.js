// ==========================================
// 1. IMPORTATION DES LIBRAIRIES ET MODULES
// ==========================================
import makeWASocket, {
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestWaWebVersion,
  initAuthCreds,
  BufferJSON,
} from "@whiskeysockets/baileys";
import cors from "cors";
import dotenv from "dotenv";
import express from "express";
import rateLimit from "express-rate-limit";
import admin from "firebase-admin";
import fs from "fs";
import crypto from "crypto";
import path from "path";
import pino from "pino";
import { registerPatternAuth } from "./patternAuth.js";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

// Alias GeniusPay (pk_ + sk_)
process.env.GENIUSPAY_API_KEY = process.env.GENIUSPAY_API_KEY || process.env.GENIUSPAY_PUBLIC_KEY;
process.env.GENIUSPAY_API_SECRET = process.env.GENIUSPAY_API_SECRET || process.env.GENIUSPAY_SECRET_KEY;

const app = express();
const PORT = process.env.PORT || 10000;

// 🛡️ CONFIGURATION PROXY RENDER (POUR RATE LIMIT)
app.set("trust proxy", 1);

// ==========================================
// 2. INITIALISATION DE FIREBASE ADMIN (AVANT LE SERVEUR)
// ==========================================
const LEGACY_MERCHANT_NAME = process.env.LEGACY_MERCHANT_NAME || "LEGACY";
const serviceAccountPath = path.resolve(process.cwd(), "serviceAccountKey.json");

if (!admin.apps.length) {
  if (fs.existsSync(serviceAccountPath)) {
    const serviceAccount = JSON.parse(fs.readFileSync(serviceAccountPath, "utf8"));
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    });
    console.log("✅ Firebase Admin initialisé via serviceAccountKey.json local.");
  } else {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    let rawPrivateKey = process.env.FIREBASE_PRIVATE_KEY;

    if (rawPrivateKey) {
      rawPrivateKey = rawPrivateKey.replace(/\\n/g, "\n");
    }

    if (!projectId || !clientEmail || !rawPrivateKey) {
      console.error("❌ ERREUR CRITIQUE : Identifiants Firebase introuvables.");
      process.exit(1);
    }

    admin.initializeApp({
      credential: admin.credential.cert({
        projectId,
        clientEmail,
        privateKey: rawPrivateKey,
      }),
    });
    console.log("✅ Firebase Admin initialisé via les variables d'environnement.");
  }
}

const db = admin.firestore();

// ==========================================
// 3. CONFIGURATION DE LA SÉCURITÉ ET DES CORS
// ==========================================
const ALLOWED_ORIGINS = (process.env.CORS_ALLOWED_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

const corsOptions = {
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    if (ALLOWED_ORIGINS.length === 0) return callback(null, true);
    if (ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
    return callback(new Error(`Origine non autorisée par CORS : ${origin}`));
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
};

app.use(cors(corsOptions));
app.options("*", cors(corsOptions));
app.use(
  express.json({
    limit: "12mb",
    verify: (req, _res, buf) => {
      if (req.originalUrl && req.originalUrl.startsWith("/api/webhook/")) req.rawBody = buf.toString("utf8");
    },
  })
);

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  skip: (req) => req.path === "/api/verify/status",
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    status: 429,
    error: "Trop de requêtes effectuées depuis cette adresse IP, veuillez réessayer plus tard.",
  },
});
app.use(limiter);

app.get("/", (req, res) => {
  res.status(200).send("🤖 Bot WhatsApp Mambo — Service opérationnel !");
});

app.get("/health", (req, res) => {
  res.status(200).json({ status: "OK", timestamp: new Date().toISOString() });
});

// ==========================================
// MIDDLEWARE D'AUTHENTIFICATION FIREBASE
// ==========================================
async function verifyFirebaseToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ success: false, error: "Accès non autorisé. Token manquant." });
  }
  const token = authHeader.split(" ")[1];
  try {
    const decodedToken = await admin.auth().verifyIdToken(token);
    req.user = decodedToken;
    next();
  } catch (error) {
    return res.status(403).json({ success: false, error: "Token invalide ou expiré." });
  }
}

// ==========================================
// ROUTE EXTRACTION CNI VIA GEMINI (SÉCURISÉE)
// ==========================================
app.post("/api/extract-cni", verifyFirebaseToken, async (req, res) => {
  try {
    console.log("[CNI] Requête reçue pour extraction.");
    const { imageBase64, mimeType } = req.body;

    if (!imageBase64) {
      return res.status(400).json({ success: false, error: "Image manquante." });
    }

    const bufferSize = Buffer.from(imageBase64, 'base64').length;
    if (bufferSize > 8 * 1024 * 1024) {
      return res.status(400).json({ success: false, error: "L'image est trop volumineuse (maximum 8 Mo)." });
    }

    const apiKey =
      process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_API_KEY ||
      process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
      process.env.REACT_APP_GEMINI_API_KEY;

    if (!apiKey) {
      console.error("[CNI] ❌ Clé API Gemini absente des variables d'environnement.");
      return res.status(500).json({ success: false, error: "Clé API Gemini non configurée sur le serveur." });
    }

    const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

    const promptText =
      "Tu es un système OCR expert en documents d'identité officiels (CNI) pour la Côte d'Ivoire. " +
      "Analyse scrupuleusement cette image. Trouve le NOM de famille et les PRÉNOMS. " +
      "Ne devine rien, n'invente aucun nom. Réponds STRICTEMENT au format texte brut avec uniquement le nom complet en majuscules (ex: DUGUY KOUASSI JEAN). " +
      "S'il y a un doute, prends les lignes indiquées sur la carte.";

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: promptText },
              {
                inline_data: {
                  mime_type: mimeType || "image/jpeg",
                  data: imageBase64,
                },
              },
            ],
          },
        ],
        generationConfig: { temperature: 0.0 },
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      console.error("❌ Erreur Gemini API Backend:", data);
      throw new Error(data.error?.message || "Erreur lors de l'analyse par Gemini.");
    }

    const extractedText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
    res.status(200).json({ success: true, text: extractedText });
  } catch (err) {
    console.error("❌ Erreur Route /api/extract-cni:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// 2.B. VOIE PRINCIPALE : PAIEMENT AUTOMATIQUE GENIUSPAY
// ==========================================
app.post("/api/payment/geniuspay", verifyFirebaseToken, async (req, res) => {
  try {
    console.log("[GeniusPay] Requête reçue :", JSON.stringify(req.body));

    const { amount, customerPhone, customerName, orderId, paymentType, userId } = req.body;

    if (!amount || !customerPhone || !orderId) {
      return res.status(400).json({
        success: false,
        error: "Champs requis manquants (montant, téléphone, orderId).",
      });
    }

    const amountNum = Number(amount);
    if (!Number.isFinite(amountNum) || amountNum < 200) {
      return res.status(400).json({
        success: false,
        error: "Montant minimum GeniusPay : 200 XOF.",
      });
    }

    const secretKey = process.env.GENIUSPAY_API_SECRET || process.env.GENIUSPAY_SECRET_KEY;
    const apiUrl = (process.env.GENIUSPAY_API_URL || "https://geniuspay.ci/api/v1/merchant").replace(/\/$/, "");

    const publicKey = process.env.GENIUSPAY_API_KEY || process.env.GENIUSPAY_PUBLIC_KEY;
    if (!secretKey || !publicKey) {
      console.error("[GeniusPay] Clé secrète absente des variables d'environnement.");
      return res.status(500).json({
        success: false,
        error: "Clés GeniusPay non configurées sur le serveur (GENIUSPAY_API_KEY et GENIUSPAY_SECRET_KEY).",
      });
    }

    const allowedTypes = ["order", "recharge_solde", "commission", "recharge_jetons", "pass_free"];
    const type = allowedTypes.includes(paymentType) ? paymentType : "order";
    // L'identité vient du token Firebase, jamais du corps de la requête.
    const metaUserId = req.user?.uid || null;

    if (type === "order") {
      const oSnap = await db.collection("orders").doc(String(orderId)).get();
      if (oSnap.exists) {
        const owner = oSnap.data().clientId || oSnap.data().userId;
        if (owner && owner !== req.user.uid) {
          return res.status(403).json({ success: false, error: "Cette commande ne vous appartient pas." });
        }
      }
    }

    let phone = String(customerPhone).replace(/\s+/g, "").replace(/^\+/, "");
    if (phone.startsWith("225") && phone.length >= 12) {
      phone = "+" + phone;
    } else if (phone.length === 10 && phone.startsWith("0")) {
      phone = "+225" + phone;
    } else if (phone.length === 9) {
      phone = "+2250" + phone;
    } else if (!phone.startsWith("+")) {
      phone = "+225" + phone;
    }

    const payload = {
      amount: amountNum,
      currency: "XOF",
      description: `Mambo ${type} #${orderId}`,
      customer: {
        phone,
        name: customerName || "Client Mambo",
        country: "CI",
      },
      metadata: {
        order_id: String(orderId),
        payment_type: type,
        user_id: metaUserId,
      },
      ...(process.env.GENIUSPAY_SUCCESS_URL ? { success_url: process.env.GENIUSPAY_SUCCESS_URL } : {}),
      ...(process.env.GENIUSPAY_ERROR_URL ? { error_url: process.env.GENIUSPAY_ERROR_URL } : {}),
    };

    console.log(`[GeniusPay] POST ${apiUrl}/payments`, JSON.stringify(payload));

    const response = await fetch(`${apiUrl}/payments`, {
      method: "POST",
      headers: geniusHeaders(),
      body: JSON.stringify(payload),
    });

    const rawText = await response.text();
    console.log(`[GeniusPay] HTTP ${response.status} →`, rawText.substring(0, 500));

    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      throw new Error(`Réponse GeniusPay non-JSON (HTTP ${response.status}) : ${rawText.substring(0, 200)}`);
    }

    if (!response.ok) {
      const rawErr =
        data?.message || data?.error || data?.errors?.[0]?.message || data?.errors?.[0] || `Erreur HTTP ${response.status} GeniusPay`;
      const errMsg =
        typeof rawErr === "string"
          ? rawErr
          : rawErr && typeof rawErr === "object"
            ? rawErr.message || JSON.stringify(rawErr)
            : String(rawErr);
      throw new Error(errMsg);
    }

    const paymentUrl =
      data?.data?.checkout_url || data?.data?.payment_url || data?.checkout_url || data?.payment_url || data?.link || data?.url;

    if (!paymentUrl) {
      throw new Error(`Aucune URL de paiement dans la réponse GeniusPay : ${rawText.substring(0, 300)}`);
    }

    console.log("[GeniusPay] ✅ URL générée :", paymentUrl);
    const reference = data?.data?.reference || data?.reference || null;
    return res.status(200).json({ success: true, paymentUrl, reference });
  } catch (err) {
    const msg =
      typeof err?.message === "string"
        ? err.message
        : typeof err === "string"
          ? err
          : JSON.stringify(err);
    console.error("❌ Erreur /api/payment/geniuspay :", msg);
    return res.status(500).json({ success: false, error: msg });
  }
});

app.get("/api/webhook/geniuspay", (req, res) => {
  res.status(200).json({
    ok: true,
    message: "Webhook GeniusPay actif. Utilisez POST pour les notifications de paiement.",
  });
});

app.post("/api/webhook/geniuspay", async (req, res) => {
  try {
    const event = req.body;
    console.log("🔔 Webhook GeniusPay reçu :", JSON.stringify(event));

    // 1) Signature (dès que GENIUSPAY_WEBHOOK_SECRET est défini, un appel non signé est refusé)
    if (GENIUSPAY_WEBHOOK_SECRET) {
      const okSig = verifyGeniusSignature({
        secret: GENIUSPAY_WEBHOOK_SECRET,
        rawBody: req.rawBody,
        signature: req.get("x-webhook-signature"),
        timestamp: req.get("x-webhook-timestamp"),
      });
      if (!okSig) {
        console.warn("⚠️ Webhook GeniusPay refusé : signature invalide ou expirée.");
        return res.status(401).json({ error: "Signature invalide." });
      }
    }

    const eventName = String(event?.event || "");
    if (eventName === "webhook.test") return res.status(200).json({ received: true, test: true });

    // 2) Le paiement est relu chez GeniusPay : seule cette réponse fait foi
    const reference = event?.data?.reference || event?.reference || null;
    if (!reference) return res.status(200).json({ received: true, ignored: "no_reference" });

    let confirmed;
    try {
      confirmed = await fetchGeniusPayment(reference);
    } catch (e) {
      console.error("❌ Relecture GeniusPay impossible :", e.message);
      return res.status(500).json({ error: "Vérification du paiement impossible, réessayez." }); // GeniusPay renverra le webhook
    }
    if (confirmed.notFound) {
      console.warn(`⚠️ Webhook GeniusPay : référence inconnue chez GeniusPay (${reference}).`);
      return res.status(200).json({ received: true, ignored: "unknown_reference" });
    }

    const p = confirmed.payment || {};
    const apiStatus = String(p.status || "");
    const isPaid = apiStatus
      ? isGeniusPaidStatus(apiStatus)
      : Boolean(GENIUSPAY_WEBHOOK_SECRET) && (eventName === "payment.success" || isGeniusPaidStatus(event?.data?.status));

    if (isPaid) {
      const meta = (p.metadata && Object.keys(p.metadata).length ? p.metadata : null) || (GENIUSPAY_WEBHOOK_SECRET ? event?.data?.metadata : null) || {};
      const orderId = meta.order_id;
      const paymentType = meta.payment_type || "order";
      const metaUserId = meta.user_id || null;
      const transactionId = String(p.reference || reference);
      const paidAmount = Number(p.amount || event?.data?.amount || 0);

      if (paymentType === "recharge_solde" && orderId) {
        const rechargeRef = db.collection("recharges_solde").doc(orderId);
        const rechargeSnap = await rechargeRef.get();
        let userId = metaUserId;
        let userName = "Utilisateur";

        if (rechargeSnap.exists) {
          const rd = rechargeSnap.data();
          userId = userId || rd.userId;
          userName = rd.userName || userName;
          if (rd.status === "credite") {
            return res.status(200).json({ received: true, duplicate: true });
          }
        }

        if (userId && paidAmount > 0) {
          const payRef = db.collection("paiements_verifies").doc(String(transactionId || `GP_${orderId}`));
          const userRef = db.collection("users").doc(userId);

          await db.runTransaction(async (tx) => {
            const paySnap = await tx.get(payRef);
            if (paySnap.exists) return;

            tx.set(payRef, {
              userId,
              userName,
              montant: paidAmount,
              transactionId: transactionId || `GP_${orderId}`,
              type: "recharge_solde",
              creditField: "solde",
              source: "geniuspay_api",
              createdAt: admin.firestore.FieldValue.serverTimestamp(),
            });
            tx.update(userRef, {
              solde: admin.firestore.FieldValue.increment(paidAmount),
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
            tx.set(
              rechargeRef,
              {
                userId,
                userName,
                montant: paidAmount,
                status: "credite",
                paymentMethod: "geniuspay_api",
                paymentTransactionId: transactionId || `GP_${orderId}`,
                creditedAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
              },
              { merge: true }
            );
          });

          await sendInAppNotification({
            userId,
            title: "💰 Solde rechargé",
            body: `${paidAmount.toLocaleString()} F ont été crédités sur votre solde via GeniusPay.`,
            type: "recharge_solde_ok",
          });
        }
        return res.status(200).json({ received: true });
      }

      if (paymentType === "commission" && orderId) {
        const orderRef = db.collection("orders").doc(orderId);
        const orderSnap = await orderRef.get();

        if (orderSnap.exists) {
          await orderRef.update({
            commissionPaid: true,
            commissionPaymentStatus: "payment_validated",
            commissionAmount: paidAmount,
            commissionPaymentMethod: "geniuspay_api",
            commissionTransactionId: transactionId || `GP_COM_${Date.now()}`,
            commissionPaidAt: admin.firestore.FieldValue.serverTimestamp(),
            paymentMethod: "geniuspay_commission",
            inAppMessage: `✅ Commission de ${paidAmount.toLocaleString()} F validée via GeniusPay !`,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });

          const orderData = orderSnap.data();
          const coursierId = orderData?.coursierId || orderData?.assignedCoursierId;
          if (coursierId) {
            await sendInAppNotification({
              userId: coursierId,
              title: "💰 Commission reçue",
              body: `Commission de ${paidAmount.toLocaleString()} F validée pour la commande #${orderData.orderId || orderId}.`,
              type: "commission_paid",
              orderId,
            });
          }
        }
        return res.status(200).json({ received: true });
      }

      if ((paymentType === "recharge_jetons" || paymentType === "pass_free") && metaUserId && paidAmount > 0) {
        try {
          const uSnap = await db.collection("users").doc(metaUserId).get();
          if (uSnap.exists) {
            const u = uSnap.data();
            const displayName = u.prenom || u.nom || u.nomComplet || u.nomBoutique || "Utilisateur";
            if (paymentType === "recharge_jetons") {
              await creditUserBalanceAtomique({
                userId: metaUserId,
                amount: paidAmount,
                transactionId,
                userName: displayName,
                creditField: "jetons",
                type: "recharge_jetons",
              });
              await sendInAppNotification({
                userId: metaUserId,
                title: "🪙 Jetons crédités",
                body: `+${paidAmount.toLocaleString()} jetons ont été ajoutés via GeniusPay.`,
                type: "recharge_jetons_ok",
              });
            } else {
              const passMatch = matchPassFreeAmount(paidAmount, u);
              if (passMatch) {
                await activatePassFreeAtomique({
                  userId: metaUserId,
                  hours: passMatch.hours,
                  amount: passMatch.amount,
                  transactionId,
                  userName: displayName,
                });
                await sendInAppNotification({
                  userId: metaUserId,
                  title: "⚡ Pass gratuit activé",
                  body: `Votre pass de ${passMatch.hours}h est actif.`,
                  type: "pass_free_ok",
                });
              } else {
                // Montant qui ne correspond à aucun pass : crédité sur le solde (comme pour un reçu Wave)
                await creditUserBalanceAtomique({
                  userId: metaUserId,
                  amount: paidAmount,
                  transactionId,
                  userName: displayName,
                  creditField: "solde",
                  type: "recharge_solde",
                });
                await sendInAppNotification({
                  userId: metaUserId,
                  title: "💰 Solde rechargé",
                  body: `${paidAmount.toLocaleString()} F ont été crédités sur votre solde via GeniusPay.`,
                  type: "recharge_solde_ok",
                });
              }
            }
          }
        } catch (e) {
          if (!(e instanceof DuplicateTransactionError || e.code === "DUPLICATE_TRANSACTION")) throw e;
        }
        return res.status(200).json({ received: true });
      }

      if (orderId) {
        const payRef = db.collection("paiements_verifies").doc(String(transactionId || `GP_${orderId}`));
        const orderRef = db.collection("orders").doc(orderId);

        let alreadyProcessed = false;
        let underpaid = false;

        // 🔒 TRANSACTION ATOMIQUE DE SÉCURITÉ ANTI-DOUBLON
        await db.runTransaction(async (tx) => {
          const paySnap = await tx.get(payRef);
          if (paySnap.exists) {
            alreadyProcessed = true;
            return;
          }

          const orderSnap = await tx.get(orderRef);
          if (!orderSnap.exists) return;

          const orderData = orderSnap.data();
          if (orderData.paymentStatus === "payment_validated") {
            alreadyProcessed = true;
            return;
          }

          const expectedAmount = Number(orderData.amount ?? orderData.prix ?? 0);
          if (expectedAmount > 0 && paidAmount < expectedAmount) {
            underpaid = true;
            return;
          }

          // Enregistrement de la preuve de paiement unique
          tx.set(payRef, {
            orderId,
            montant: paidAmount,
            transactionId: transactionId || `GP_${orderId}`,
            type: "paiement_commande_geniuspay",
            source: "geniuspay_webhook",
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
          });

          // Mise à jour sécurisée de la commande
          tx.update(orderRef, {
            status: "paye_api_valide",
            paymentStatus: "payment_validated",
            paymentMethod: "geniuspay_api",
            paymentValidatedAt: admin.firestore.FieldValue.serverTimestamp(),
            paymentTransactionId: transactionId || `GP_${Date.now()}`,
            inAppMessage: `✅ Paiement de ${paidAmount.toLocaleString()} F validé automatiquement via GeniusPay !`,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        });

        // Notifications envoyées hors de la transaction une fois l'atomicité garantie
        if (underpaid) {
          console.warn(`⚠️ GeniusPay : paiement ${paidAmount} F inférieur au montant de la commande ${orderId}, non validé.`);
        }
        if (!alreadyProcessed && !underpaid) {
          const orderSnap = await orderRef.get();
          if (orderSnap.exists) {
            const orderData = orderSnap.data();
            const clientId = orderData.clientId || orderData.userId;
            if (clientId) {
              await sendInAppNotification({
                userId: clientId,
                title: "Commande enregistrée",
                body: `Votre commande #${orderData.orderId || orderId} a bien été enregistrée et payée. Mambo vous informera de l'évolution de votre livraison.`,
                type: "order_created",
                orderId,
              });
            }

            const vendeurId = orderData?.vendeurId || orderData?.vendorId;
            if (vendeurId) {
              await sendInAppNotification({
                userId: vendeurId,
                title: `💰 Paiement GeniusPay reçu`,
                body: `La commande #${orderData.orderId || orderId} (${paidAmount} F) a été réglée par le client.`,
                type: "vendeur_order_paid",
                orderId,
              });
            }
          }
        }
      }
    }

    res.status(200).json({ received: true });
  } catch (err) {
    console.error("❌ Erreur Webhook GeniusPay:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 2.C. VÉRIFICATION DU NUMÉRO WHATSAPP (ROUTES APP)
// ==========================================
const verifyStatusLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  keyGenerator: (req) => req.user?.uid || "anon",
  validate: false,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, code: "RATE_LIMIT", error: "Trop de requêtes, patientez un instant." },
});

const verifyFail = (res, status, code, error, extra = {}) =>
  res.status(status).json({ success: false, code, error, ...extra });

// 1) L'app demande une référence à envoyer au bot.
app.post("/api/verify/start", verifyFirebaseToken, async (req, res) => {
  try {
    const uid = req.user.uid;
    const userSnap = await db.collection("users").doc(uid).get();
    if (!userSnap.exists) return verifyFail(res, 404, "NO_USER", "Compte introuvable.");

    const u = userSnap.data();
    if (u.phoneVerified === true) return res.status(200).json({ success: true, verified: true });

    const declaredLocal = toLocalCiPhone(u.telephone || u.phone || u.telephoneE164);
    if (!declaredLocal || declaredLocal.length !== 10) {
      return verifyFail(res, 400, "BAD_PHONE", "Le numéro enregistré sur ce compte est invalide. Contactez l'assistance.");
    }

    const vRef = db.collection("wa_verifications").doc(uid);
    const exSnap = await vRef.get();
    const ex = exSnap.exists ? exSnap.data() : null;
    const now = Date.now();

    const buildPayload = (ref, expiresAtMs) => ({
      success: true,
      verified: false,
      ref,
      message: `MAMBO-${ref}`,
      waNumber: WA_BOT_NUMBER,
      waLink: `https://wa.me/${WA_BOT_NUMBER}?text=${encodeURIComponent(`MAMBO-${ref}`)}`,
      expiresAt: expiresAtMs,
      maskedPhone: maskPhone(declaredLocal),
    });

    // Écran rouvert alors qu'une référence est encore valable : on la renvoie sans en créer une autre.
    if (ex && (ex.status === "pending" || ex.status === "code_sent") && (ex.refExpiresAtMs || 0) > now + 60 * 1000) {
      return res.status(200).json(buildPayload(ex.ref, ex.refExpiresAtMs));
    }

    // Limite de nouvelles références par heure.
    let windowStart = ex?.startsWindowStartMs || now;
    let count = ex?.startsCount || 0;
    if (now - windowStart > 60 * 60 * 1000) {
      windowStart = now;
      count = 0;
    }
    if (count >= VERIFY_MAX_STARTS_PER_HOUR) {
      return verifyFail(res, 429, "TOO_MANY_STARTS", "Trop de tentatives. Réessayez dans une heure.");
    }

    let ref = generateVerifyRef();
    for (let i = 0; i < 3; i++) {
      const dup = await db.collection("wa_verifications").where("ref", "==", ref).limit(1).get();
      if (dup.empty) break;
      ref = generateVerifyRef();
    }

    const refExpiresAtMs = now + VERIFY_REF_TTL_MS;
    await vRef.set({
      uid,
      ref,
      status: "pending",
      refExpiresAtMs,
      startsWindowStartMs: windowStart,
      startsCount: count + 1,
      changeWindowStartMs: ex?.changeWindowStartMs || null,
      changeCount: ex?.changeCount || 0,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return res.status(200).json(buildPayload(ref, refExpiresAtMs));
  } catch (err) {
    console.error("❌ /api/verify/start :", err.message);
    return verifyFail(res, 500, "SERVER", "Erreur serveur. Réessayez.");
  }
});

// 2) L'app demande où en est la vérification (le bot a-t-il envoyé le code ?).
app.get("/api/verify/status", verifyFirebaseToken, verifyStatusLimiter, async (req, res) => {
  try {
    const uid = req.user.uid;
    const [userSnap, vSnap] = await Promise.all([
      db.collection("users").doc(uid).get(),
      db.collection("wa_verifications").doc(uid).get(),
    ]);
    const u = userSnap.exists ? userSnap.data() : {};
    const v = vSnap.exists ? vSnap.data() : null;
    return res.status(200).json({
      success: true,
      verified: u.phoneVerified === true,
      status: v?.status || "none",
      codeSent: v?.status === "code_sent",
      expiresAt: v?.refExpiresAtMs || null,
      codeExpiresAt: v?.codeExpiresAtMs || null,
    });
  } catch (err) {
    console.error("❌ /api/verify/status :", err.message);
    return verifyFail(res, 500, "SERVER", "Erreur serveur.");
  }
});

// 3) L'app envoie le code reçu sur WhatsApp.
app.post("/api/verify/confirm", verifyFirebaseToken, async (req, res) => {
  try {
    const uid = req.user.uid;
    const code = String(req.body?.code || "").replace(/\D/g, "");
    if (code.length !== 6) return verifyFail(res, 400, "BAD_FORMAT", "Le code comporte 6 chiffres.");

    const vRef = db.collection("wa_verifications").doc(uid);
    const userRef = db.collection("users").doc(uid);

    const result = await db.runTransaction(async (tx) => {
      const vSnap = await tx.get(vRef);
      if (!vSnap.exists) return { error: "NO_SESSION" };
      const v = vSnap.data();

      if (v.status === "verified") return { ok: true };
      if (v.status !== "code_sent") return { error: "NO_CODE" };
      if (Date.now() > (v.codeExpiresAtMs || 0)) return { error: "EXPIRED" };
      const attempts = v.codeAttempts || 0;
      if (attempts >= VERIFY_MAX_ATTEMPTS) return { error: "LOCKED" };

      if (!safeEqualHex(hashVerifyCode(uid, code), v.codeHash)) {
        tx.update(vRef, { codeAttempts: attempts + 1 });
        return { error: "BAD_CODE", left: Math.max(0, VERIFY_MAX_ATTEMPTS - attempts - 1) };
      }

      const idRef = db.collection("wa_identities").doc(v.waPhone);
      const [idSnap, userSnap] = await Promise.all([tx.get(idRef), tx.get(userRef)]);
      if (!userSnap.exists) return { error: "NO_USER" };
      if (idSnap.exists && idSnap.data().uid !== uid) return { error: "PHONE_TAKEN" };

      const u = userSnap.data();
      const declaredLocal = toLocalCiPhone(u.telephone || u.phone || u.telephoneE164);
      if (declaredLocal !== v.waPhone) return { error: "PHONE_CHANGED" };

      const ts = admin.firestore.FieldValue.serverTimestamp();
      tx.set(idRef, { uid, waPhone: v.waPhone, waLid: v.waLid || null, verifiedAt: ts });
      tx.update(userRef, {
        phoneVerified: true,
        phoneVerifiedAt: ts,
        waPhone: v.waPhone,
        ...(v.waLid ? { whatsappLid: v.waLid } : {}),
        updatedAt: ts,
      });
      tx.update(vRef, {
        status: "verified",
        verifiedAt: ts,
        codeHash: admin.firestore.FieldValue.delete(),
      });
      return { ok: true };
    });

    if (result.ok) return res.status(200).json({ success: true, verified: true });

    const MESSAGES = {
      NO_SESSION: [400, "Aucune vérification en cours. Relancez-la."],
      NO_CODE: [409, "Le bot n'a pas encore envoyé de code. Envoyez le message WhatsApp puis patientez quelques secondes."],
      EXPIRED: [410, "Ce code a expiré. Relancez la vérification."],
      LOCKED: [423, "Trop d'essais. Relancez la vérification pour obtenir un nouveau code."],
      BAD_CODE: [400, "Code incorrect."],
      NO_USER: [404, "Compte introuvable."],
      PHONE_TAKEN: [409, "Ce numéro est déjà vérifié sur un autre compte."],
      PHONE_CHANGED: [409, "Le numéro du compte a changé. Relancez la vérification."],
    };
    const [status, message] = MESSAGES[result.error] || [400, "Vérification impossible."];
    return verifyFail(res, status, result.error, message, result.left != null ? { attemptsLeft: result.left } : {});
  } catch (err) {
    console.error("❌ /api/verify/confirm :", err.message);
    return verifyFail(res, 500, "SERVER", "Erreur serveur. Réessayez.");
  }
});

// 4) Correction d'un numéro saisi par erreur à l'inscription (uniquement tant que le compte n'est pas vérifié).
//    Le mot de passe Firebase dérive du pattern ET du numéro : l'app le met à jour juste après cet appel
//    (updatePassword), et rappelle cette route avec l'ancien numéro si ça échoue.
app.post("/api/verify/change-phone", verifyFirebaseToken, async (req, res) => {
  try {
    const uid = req.user.uid;
    const newLocal = toLocalCiPhone(req.body?.newPhone);
    if (!/^0\d{9}$/.test(newLocal)) {
      return verifyFail(res, 400, "BAD_PHONE", "Numéro invalide (10 chiffres, ex : 0707070707).");
    }
    const newE164 = `225${newLocal}`;

    const userRef = db.collection("users").doc(uid);
    const vRef = db.collection("wa_verifications").doc(uid);
    const [userSnap, vSnap] = await Promise.all([userRef.get(), vRef.get()]);
    if (!userSnap.exists) return verifyFail(res, 404, "NO_USER", "Compte introuvable.");
    const u = userSnap.data();

    if (u.phoneVerified === true) {
      return verifyFail(res, 409, "ALREADY_VERIFIED", "Ce numéro est déjà vérifié et ne peut plus être modifié ici.");
    }
    if (u.method !== "pattern") {
      return verifyFail(res, 400, "NOT_PATTERN", "Ce compte ne se connecte pas par schéma. Contactez l'assistance.");
    }

    const oldLocal = toLocalCiPhone(u.telephone || u.phone || u.telephoneE164);
    if (oldLocal === newLocal) return verifyFail(res, 400, "SAME_PHONE", "C'est déjà le numéro de ce compte.");

    // Limite : 5 changements par 24 h
    const now = Date.now();
    const ex = vSnap.exists ? vSnap.data() : {};
    let wStart = ex.changeWindowStartMs || now;
    let changes = ex.changeCount || 0;
    if (now - wStart > 24 * 60 * 60 * 1000) {
      wStart = now;
      changes = 0;
    }
    if (changes >= 5) return verifyFail(res, 429, "TOO_MANY_CHANGES", "Trop de changements aujourd'hui. Réessayez demain.");

    // Le nouveau numéro ne doit appartenir à personne d'autre
    const [a, b, c, idx, ident] = await Promise.all([
      db.collection("users").where("telephone", "==", newLocal).limit(1).get(),
      db.collection("users").where("telephone", "==", newE164).limit(1).get(),
      db.collection("users").where("phone", "==", newLocal).limit(1).get(),
      db.collection("phoneIndex").doc(newE164).get(),
      db.collection("wa_identities").doc(newLocal).get(),
    ]);
    const takenBy = [...a.docs, ...b.docs, ...c.docs].find((d) => d.id !== uid);
    if (takenBy || (idx.exists && idx.data().uid !== uid) || (ident.exists && ident.data().uid !== uid)) {
      return verifyFail(res, 409, "PHONE_TAKEN", "Ce numéro est déjà associé à un compte.");
    }

    const oldE164 = `225${oldLocal}`;
    const oldIdxSnap = await db.collection("phoneIndex").doc(oldE164).get();
    const oldIdx = oldIdxSnap.exists ? oldIdxSnap.data() : {};
    const ts = admin.firestore.FieldValue.serverTimestamp();

    const newIdx = {
      uid,
      email: oldIdx.email || u.technicalEmail || u.email,
      role: oldIdx.role || u.role,
      sectorZone: oldIdx.sectorZone || u.sectorZone || u.zone || null,
      zone: oldIdx.zone || u.zone || u.sectorZone || null,
      method: "pattern",
      telephone: newLocal,
      telephoneE164: newE164,
      createdAt: oldIdx.createdAt || ts,
      updatedAt: ts,
    };

    const batch = db.batch();
    batch.update(userRef, {
      telephone: newLocal,
      phone: newLocal,
      telephoneE164: newE164,
      phoneChangedAt: ts,
      updatedAt: ts,
    });
    batch.set(db.collection("phoneIndex").doc(newE164), newIdx);
    if (oldIdxSnap.exists && oldE164 !== newE164) batch.delete(db.collection("phoneIndex").doc(oldE164));
    batch.set(
      vRef,
      { uid, status: "none", changeWindowStartMs: wStart, changeCount: changes + 1, ref: admin.firestore.FieldValue.delete() },
      { merge: true }
    );
    await batch.commit();

    return res.status(200).json({ success: true, oldPhone: oldLocal, newPhone: newLocal });
  } catch (err) {
    console.error("❌ /api/verify/change-phone :", err.message);
    return verifyFail(res, 500, "SERVER", "Erreur serveur. Réessayez.");
  }
});

// ==========================================
// CONNEXION PAR SCHÉMA VÉRIFIÉE CÔTÉ SERVEUR
// (remplace le mot de passe calculé dans le navigateur)
// ==========================================
registerPatternAuth(app, { admin, db, verifyFirebaseToken });

app.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 Serveur HTTP démarré sur le port ${PORT}`);
  setTimeout(() => {
    connectToWhatsApp();
  }, 3000);
});
// ==========================================
// 4. FONCTIONS UTILITAIRES & LOGIQUE WHATSAPP
// ==========================================
async function safeSendMessage(sock, jid, content) {
  try {
    return await sock.sendMessage(jid, content);
  } catch (err) {
    console.error(`[WHATSAPP SEND ERROR] ❌ Échec envoi vers ${jid} :`, err.message);
    throw err;
  }
}

async function sendInAppNotification({ userId, title, body, type, courseId, orderId, extra = {} }) {
  if (!userId) return;
  const safeTitle = title || "Mambo Information";
  const safeBody = body || "";
  try {
    await db.collection("inAppMessages").add({
      receiverId: userId,
      title: safeTitle,
      body: safeBody,
      text: safeBody,
      type: type || "system_notification",
      senderId: "system_mambo",
      senderName: "Mambo",
      courseId: courseId || null,
      orderId: orderId || null,
      read: false,
      whatsappRelayed: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      timestamp: admin.firestore.FieldValue.serverTimestamp(),
      ...extra,
    });
  } catch (e) {
    console.warn("[IN-APP NOTIF ERROR]:", e.message);
  }
}

async function sendWhatsAppToVendor(sock, vendorId, messageText) {
  if (!vendorId) return;
  try {
    const userDoc = await db.collection("users").doc(vendorId).get();
    if (!userDoc.exists) return;
    const userData = userDoc.data();

    let targetJid = "";
    if (userData.whatsappLid) {
      targetJid = userData.whatsappLid.includes("@") ? userData.whatsappLid : `${userData.whatsappLid}@lid`;
    } else if (userData.telephone || userData.phone) {
      const phone = toLocalCiPhone(userData.telephone || userData.phone);
      if (phone) targetJid = `225${phone}@s.whatsapp.net`;
    }

    if (targetJid) {
      await safeSendMessage(sock, targetJid, { text: messageText });
    }
  } catch (err) {
    console.warn("[WhatsApp Vendeur Direct Error]:", err.message);
  }
}

function sanitizePhoneNumber(rawInput) {
  if (!rawInput) return "";
  let digits = String(rawInput).replace(/[^0-9]/g, "");
  if (digits.startsWith("225") && digits.length >= 12) {
    digits = digits.slice(3);
  }
  return digits;
}

function getPhoneVariants(from) {
  if (!from) return [];
  const digits = String(from).replace(/[^0-9]/g, "");
  if (!digits) return [];
  if (digits.length === 6) return [digits];
  let local10 = "";
  if (digits.startsWith("225") && digits.length >= 12) {
    local10 = digits.slice(3);
  } else if (digits.length === 10) {
    local10 = digits;
  } else if (digits.length === 9) {
    local10 = "0" + digits;
  } else {
    local10 = digits;
  }
  const baseWithoutZero = local10.startsWith("0") ? local10.slice(1) : local10;
  const withZero = local10.startsWith("0") ? local10 : "0" + local10;
  return Array.from(new Set([withZero, baseWithoutZero, `225${baseWithoutZero}`, `225${withZero}`, digits])).slice(0, 10);
}

function toLocalCiPhone(raw) {
  let d = sanitizePhoneNumber(raw);
  if (!d) return "";
  if (d.length === 10 && d.startsWith("0")) return d;
  if (d.length === 9) return "0" + d;
  if (d.length >= 8 && d.length <= 10) return d.startsWith("0") ? d : "0" + d;
  return d;
}

// ==========================================
// GENIUSPAY : OUTILS DE SÉCURITÉ DU WEBHOOK
// ------------------------------------------
// Un webhook n'est jamais cru sur parole : (1) signature HMAC si GENIUSPAY_WEBHOOK_SECRET est défini,
// (2) dans tous les cas, le paiement est relu chez GeniusPay (GET /payments/{reference}) avec vos clés,
// et c'est CETTE réponse qui fait foi (statut, montant, metadata).
// ==========================================
// <genius-helpers>
const GENIUSPAY_WEBHOOK_SECRET = process.env.GENIUSPAY_WEBHOOK_SECRET || "";
const GENIUSPAY_PAID_STATUSES = ["completed", "success", "succeeded", "paid"];

function geniusApiBase() {
  return (process.env.GENIUSPAY_API_URL || "https://geniuspay.ci/api/v1/merchant").replace(/\/$/, "");
}

// X-API-Key = clé PUBLIQUE (pk_...), X-API-Secret = clé SECRÈTE (sk_...)
function geniusHeaders() {
  return {
    "Content-Type": "application/json",
    "X-API-Key": process.env.GENIUSPAY_API_KEY || process.env.GENIUSPAY_PUBLIC_KEY || "",
    "X-API-Secret": process.env.GENIUSPAY_API_SECRET || process.env.GENIUSPAY_SECRET_KEY || "",
  };
}

// Signature = HMAC-SHA256(timestamp + "." + corps brut, whsec_...), hex (ou base64), horodatage à ±300 s.
function verifyGeniusSignature({ secret, rawBody, signature, timestamp, nowMs = Date.now() }) {
  if (!secret || !signature || !timestamp || !rawBody) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  const tsMs = ts < 1e12 ? ts * 1000 : ts;
  if (Math.abs(nowMs - tsMs) > 300 * 1000) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest();
  const given = String(signature).trim().replace(/^sha256=/i, "");
  return [Buffer.from(given, "hex"), Buffer.from(given, "base64")].some(
    (c) => c.length === expected.length && crypto.timingSafeEqual(c, expected)
  );
}

function isGeniusPaidStatus(status) {
  return GENIUSPAY_PAID_STATUSES.includes(String(status || "").toLowerCase());
}
// </genius-helpers>

// Relit le paiement chez GeniusPay. Renvoie { notFound:true } ou { payment }. Lève une erreur si l'API est injoignable.
async function fetchGeniusPayment(reference) {
  const response = await fetch(`${geniusApiBase()}/payments/${encodeURIComponent(reference)}`, {
    method: "GET",
    headers: geniusHeaders(),
  });
  if (response.status === 404) return { notFound: true };
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (_) {
    /* géré ci-dessous */
  }
  if (!response.ok || !json) throw new Error(`GeniusPay GET HTTP ${response.status} : ${text.substring(0, 200)}`);
  return { payment: json.data || json };
}

// ==========================================
// VÉRIFICATION DU NUMÉRO WHATSAPP (ANTI FAUX NUMÉROS)
// ------------------------------------------
// Flux : l'app appelle /api/verify/start → reçoit une référence MAMBO-XXXXXXXX
//        → l'utilisateur envoie cette référence au bot WhatsApp
//        → le bot lit le numéro réel de l'expéditeur, le compare à celui du compte,
//          puis répond avec un code à 6 chiffres
//        → l'app envoie le code à /api/verify/confirm → users/{uid}.phoneVerified = true
// ==========================================
// <verify-helpers>
const WA_BOT_NUMBER = String(process.env.WA_BOT_NUMBER || "2250778073456").replace(/\D/g, "");
const VERIFY_REF_TTL_MS = 10 * 60 * 1000; // validité de la référence
const VERIFY_CODE_TTL_MS = 10 * 60 * 1000; // validité du code envoyé par le bot
const VERIFY_MAX_ATTEMPTS = 5; // essais de code avant blocage
const VERIFY_MAX_STARTS_PER_HOUR = 5; // nouvelles références par heure et par compte
const VERIFY_RESEND_MIN_MS = 30 * 1000; // anti-spam : un seul code toutes les 30 s
const VERIFY_REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sans I, O, 0, 1
// La référence doit contenir au moins un chiffre ET une lettre : évite de réagir à "mambo livraison".
const VERIFY_REF_REGEX = /MAMBO[\s_-]*((?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{8})/i;
const VERIFY_SECRET = process.env.VERIFY_SECRET || "mambo-verify-secret";
// Option : ne plus relayer les notifications WhatsApp aux livreurs dont le numéro n'est pas vérifié.
const REQUIRE_VERIFIED_FOR_LIVREUR_RELAY = process.env.WA_RELAY_REQUIRES_VERIFIED === "true";

function generateVerifyRef() {
  for (;;) {
    let s = "";
    for (let i = 0; i < 8; i++) s += VERIFY_REF_ALPHABET[crypto.randomInt(VERIFY_REF_ALPHABET.length)];
    if (/\d/.test(s) && /[A-Z]/.test(s)) return s;
  }
}

function generateVerifyCode() {
  return String(crypto.randomInt(100000, 1000000));
}

function hashVerifyCode(uid, code) {
  return crypto.createHmac("sha256", VERIFY_SECRET).update(`${uid}:${code}`).digest("hex");
}

function safeEqualHex(a, b) {
  try {
    const ba = Buffer.from(String(a), "hex");
    const bb = Buffer.from(String(b), "hex");
    return ba.length > 0 && ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
  } catch (_) {
    return false;
  }
}

function extractMessageText(msg) {
  let m = msg?.message || {};
  m =
    m.ephemeralMessage?.message ||
    m.viewOnceMessage?.message ||
    m.documentWithCaptionMessage?.message ||
    m;
  return m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || "";
}

function extractVerifyRef(text) {
  const m = String(text || "").match(VERIFY_REF_REGEX);
  return m ? m[1].toUpperCase() : null;
}

// "2250707070707:12@s.whatsapp.net" -> "2250707070707" (vide si ce n'est pas un JID numéro)
function jidToDigits(jid) {
  if (typeof jid !== "string" || !jid.endsWith("@s.whatsapp.net")) return "";
  return jid.split("@")[0].split(":")[0].replace(/\D/g, "");
}

function isLivreurRoleName(role) {
  const r = String(role || "").toLowerCase();
  return r.includes("livreur") || r === "driver";
}

// 0707070707 -> 07••••••07
function maskPhone(local) {
  const d = String(local || "");
  if (d.length < 6) return "••••";
  return d.slice(0, 2) + "•".repeat(d.length - 4) + d.slice(-2);
}

// Numéro réel de l'expéditeur. Chats "@lid" : Baileys v7 fournit le numéro dans remoteJidAlt / participantAlt,
// ou via le mapping interne LID -> numéro.
async function resolveSenderPhone(sock, msg) {
  const k = msg?.key || {};
  const direct = [k.remoteJid, k.participant, k.remoteJidAlt, k.participantAlt, k.participantPn, k.senderPn, msg?.senderPn];
  for (const j of direct) {
    const d = jidToDigits(j);
    if (d) return d;
  }
  const lid = [k.remoteJid, k.participant].find((j) => typeof j === "string" && j.endsWith("@lid"));
  const repo = sock?.signalRepository?.lidMapping;
  if (lid && repo && typeof repo.getPNForLID === "function") {
    for (const arg of [lid, lid.split("@")[0]]) {
      try {
        const pn = await repo.getPNForLID(arg);
        if (!pn) continue;
        const d = jidToDigits(String(pn).includes("@") ? pn : `${pn}@s.whatsapp.net`);
        if (d) return d;
      } catch (_) {
        /* on essaie l'argument suivant */
      }
    }
  }
  return "";
}
// </verify-helpers>

// Reçoit un message WhatsApp ; renvoie true si c'était un message de vérification (déjà traité).
async function handlePhoneVerificationMessage(sock, msg) {
  const remoteJid = msg.key.remoteJid;
  const ref = extractVerifyRef(extractMessageText(msg));
  if (!ref) return false;

  const reply = (text) => safeSendMessage(sock, remoteJid, { text });

  const snap = await db.collection("wa_verifications").where("ref", "==", ref).limit(1).get();
  if (snap.empty) {
    await reply("❌ Code de vérification inconnu ou expiré.\n\nRouvrez l'application Mambo pour en obtenir un nouveau.");
    return true;
  }

  const vDoc = snap.docs[0];
  const v = vDoc.data();
  const uid = vDoc.id;
  const now = Date.now();

  if (v.status === "verified") {
    await reply("✅ Votre numéro est déjà vérifié. Retournez dans l'application Mambo.");
    return true;
  }
  if (now > (v.refExpiresAtMs || 0)) {
    await reply("⌛ Ce code de vérification a expiré.\n\nRouvrez l'application Mambo pour en obtenir un nouveau.");
    return true;
  }
  if (v.codeSentAtMs && now - v.codeSentAtMs < VERIFY_RESEND_MIN_MS) {
    return true; // un code vient d'être envoyé, on évite le spam
  }

  const userSnap = await db.collection("users").doc(uid).get();
  if (!userSnap.exists) {
    await reply("⚠️ Compte introuvable. Contactez l'assistance Mambo.");
    return true;
  }
  const u = userSnap.data();
  const declaredLocal = toLocalCiPhone(u.telephone || u.phone || u.telephoneE164);

  const senderDigits = await resolveSenderPhone(sock, msg);
  if (!senderDigits) {
    console.warn(`[Vérif] Numéro de l'expéditeur illisible (jid=${remoteJid}) pour uid=${uid}`);
    await reply(
      "⚠️ Nous n'avons pas pu lire votre numéro WhatsApp.\n\nRéessayez depuis le téléphone dont le numéro est celui de votre compte, ou contactez l'assistance Mambo."
    );
    return true;
  }
  const senderLocal = toLocalCiPhone(senderDigits);

  if (!declaredLocal || senderLocal !== declaredLocal) {
    console.warn(`[Vérif] Numéro différent pour uid=${uid} (compte=${maskPhone(declaredLocal)} / WhatsApp=${maskPhone(senderLocal)})`);
    await reply(
      `⚠️ Ce numéro WhatsApp ne correspond pas à celui de votre compte Mambo (${maskPhone(declaredLocal)}).\n\nEnvoyez le message depuis le WhatsApp du numéro utilisé à l'inscription.`
    );
    return true;
  }

  const idSnap = await db.collection("wa_identities").doc(senderLocal).get();
  if (idSnap.exists && idSnap.data().uid !== uid) {
    await reply("⚠️ Ce numéro WhatsApp est déjà vérifié sur un autre compte Mambo. Contactez l'assistance.");
    return true;
  }

  const code = generateVerifyCode();
  await vDoc.ref.update({
    status: "code_sent",
    codeHash: hashVerifyCode(uid, code),
    codeAttempts: 0,
    codeExpiresAtMs: now + VERIFY_CODE_TTL_MS,
    codeSentAtMs: now,
    codeSentAt: admin.firestore.FieldValue.serverTimestamp(),
    waJid: remoteJid,
    waLid: remoteJid.endsWith("@lid") ? remoteJid : null,
    waPhone: senderLocal,
  });

  await reply(
    `🔐 *Mambo* — votre code de vérification : *${code}*\n\nSaisissez-le dans l'application. Valable 10 minutes.\nNe le communiquez à personne.`
  );
  return true;
}

// ==========================================
// ADAPTATEUR D'AUTHENTIFICATION FIRESTORE POUR BAILEYS
// ==========================================
async function useFirestoreAuthState(db, collectionName = "mambo_whatsapp_session") {
  const writeData = async (data, id) => {
    const jsonString = JSON.stringify(data, BufferJSON.replacer);
    await db.collection(collectionName).doc(id).set({ data: jsonString });
  };

  const readData = async (id) => {
    try {
      const docSnap = await db.collection(collectionName).doc(id).get();
      if (!docSnap.exists) return null;
      return JSON.parse(docSnap.data().data, BufferJSON.reviver);
    } catch (error) {
      return null;
    }
  };

  const removeData = async (id) => {
    try {
      await db.collection(collectionName).doc(id).delete();
    } catch (_) {}
  };

  const creds = (await readData("creds")) || initAuthCreds();

  const state = {
    creds,
    keys: {
      get: async (type, ids) => {
        const data = {};
        for (const id of ids) {
          const value = await readData(`${type}-${id}`);
          if (value) {
            data[id] = value;
          }
        }
        return data;
      },
      set: async (data) => {
        const tasks = [];
        for (const category of Object.keys(data)) {
          for (const id of Object.keys(data[category])) {
            const value = data[category][id];
            const key = `${category}-${id}`;
            if (value) {
              tasks.push(writeData(value, key));
            } else {
              tasks.push(removeData(key));
            }
          }
        }
        await Promise.all(tasks);
      },
    },
  };

  return {
    state,
    saveCreds: async () => {
      await writeData(state.creds, "creds");
    },
  };
}

// ==========================================
// 5. VOIE ALTERNATIVE : TRAITEMENT & REÇUS WAVE (IA GEMINI)
// ==========================================
const PASS_FREE_PRICES = {
  abidjan: { h12: 2000, h24: 5000 },
  externe: { h12: 500, h24: 1000 },
};

function isLivreurExterne(userData) {
  const role = String(userData?.role || "").toLowerCase();
  const zone = String(userData?.zone || userData?.sectorZone || "abidjan").toLowerCase();
  if (role.includes("externe") || role.includes("livreur-")) return true;
  if (zone && zone !== "abidjan") return true;
  return false;
}

function matchPassFreeAmount(amount, userData) {
  const n = Number(amount) || 0;
  const prices = isLivreurExterne(userData) ? PASS_FREE_PRICES.externe : PASS_FREE_PRICES.abidjan;
  if (n === prices.h12) return { hours: 12, amount: n };
  if (n === prices.h24) return { hours: 24, amount: n };
  return null;
}

async function callGeminiReceiptVerification({ base64Image, merchantAttendu, montantAttendu }) {
  if (!base64Image || base64Image.length < 1000) {
    throw new Error("Image invalide ou illisible.");
  }

  const apiKey =
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
    process.env.REACT_APP_GEMINI_API_KEY;

  if (!apiKey) {
    throw new Error("Configuration IA manquante. Contactez l'assistance Mambo.");
  }

  const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";
  const merchantHint = merchantAttendu ? String(merchantAttendu).trim() : LEGACY_MERCHANT_NAME;
  const amountHint =
    montantAttendu != null && montantAttendu !== "" ? Number(montantAttendu) : null;

  const systemPrompt = `Tu es un contrôleur de sécurité strict pour l'application Mambo (Côte d'Ivoire).
Tu analyses UNIQUEMENT des captures d'écran de reçus de paiement WAVE (application mobile Money Wave).

RÈGLES ABSOLUES :
1. Le document DOIT être un reçu Wave officiel (logo Wave, structure standard Wave CI).
2. Le statut de la transaction DOIT être "Complété", "Réussi", "Success", "Completed" ou équivalent positif.
3. Extrais le montant exact payé (en FCFA, nombre entier).
4. Extrais l'identifiant de transaction Wave (Transaction ID, Ref, ID, ou code unique).
5. Extrais le nom du marchand / destinataire si visible.
6. Si ce n'est PAS un reçu Wave, ou statut non réussi, ou image floue/tronquée, isValid = false.

Réponds UNIQUEMENT avec un JSON valide, sans markdown :
{
  "isValid": boolean,
  "transactionId": "string ou null",
  "detectedAmount": number ou null,
  "merchantName": "string ou null",
  "buyerPhone": "string ou null",
  "transactionDate": "ISO string ou null",
  "statusText": "string ou null",
  "checklist": {
    "isWaveReceipt": boolean,
    "isMerchantCorrect": boolean,
    "isAmountCorrect": boolean,
    "isStatusCompleted": boolean
  },
  "rejectionReason": "string ou null"
}

Marchand attendu : ${merchantHint}
Montant attendu : ${amountHint != null ? amountHint : "non spécifié (extraire le montant visible)"}
isAmountCorrect = true si montant extrait == montant attendu (quand fourni), sinon true si montant > 0 visible.`;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const body = {
    contents: [
      {
        parts: [
          { text: systemPrompt },
          { inline_data: { mime_type: "image/jpeg", data: base64Image } },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 1024,
      responseMimeType: "application/json",
    },
  };

  let rawText = "";
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      throw new Error(`Erreur API Gemini (${response.status}). Renvoyez une capture nette du reçu Wave.`);
    }

    const json = await response.json();
    const parts = json?.candidates?.[0]?.content?.parts;
    rawText = (Array.isArray(parts) && parts.map((p) => p.text || "").join("")) || json?.candidates?.[0]?.content?.parts?.[0]?.text || "";

    if (!rawText) {
      throw new Error("Réponse IA vide. Renvoyez une capture nette du reçu Wave.");
    }
  } catch (fetchErr) {
    if (fetchErr.message && (fetchErr.message.includes("Gemini") || fetchErr.message.includes("IA"))) {
      throw fetchErr;
    }
    throw new Error("Impossible de contacter le service de vérification IA. Réessayez.");
  }

  let parsed;
  try {
    let cleaned = rawText.trim();
    if (cleaned.startsWith("```")) {
      cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    }
    parsed = JSON.parse(cleaned);
  } catch (_) {
    throw new Error("L'IA n'a pas pu lire le reçu de façon fiable. Envoyez une capture complète depuis Wave.");
  }

  const checklist = {
    isWaveReceipt: Boolean(parsed?.checklist?.isWaveReceipt),
    isMerchantCorrect: Boolean(parsed?.checklist?.isMerchantCorrect ?? true),
    isAmountCorrect: Boolean(parsed?.checklist?.isAmountCorrect ?? true),
    isStatusCompleted: Boolean(parsed?.checklist?.isStatusCompleted),
  };

  const detectedAmount = parsed?.detectedAmount != null ? Number(parsed.detectedAmount) : null;
  let transactionId = (parsed?.transactionId && String(parsed.transactionId).trim()) || null;

  if (!transactionId || transactionId.length < 4) {
    const crypto = await import("crypto");
    const hash = crypto.createHash("sha256").update(base64Image.slice(0, 8000) + String(detectedAmount || 0)).digest("hex").slice(0, 20).toUpperCase();
    transactionId = `WAVE_${hash}`;
  }

  let amountMatches = true;
  if (amountHint != null && !isNaN(amountHint) && amountHint > 0 && detectedAmount != null) {
    amountMatches = Number(detectedAmount) === Number(amountHint);
  }

  const isValid =
    Boolean(parsed?.isValid) &&
    checklist.isWaveReceipt &&
    checklist.isStatusCompleted &&
    detectedAmount != null &&
    detectedAmount > 0 &&
    amountMatches &&
    Boolean(transactionId);

  return {
    isValid,
    transactionId,
    detectedAmount: detectedAmount || 0,
    buyerPhone: parsed?.buyerPhone || "",
    merchantName: parsed?.merchantName || null,
    checklist,
    rejectionReason: parsed?.rejectionReason || (!amountMatches ? `montant extrait (${detectedAmount}) ≠ commande (${amountHint})` : null),
  };
}

class DuplicateTransactionError extends Error {
  constructor() {
    super("DUPLICATE_TRANSACTION");
    this.code = "DUPLICATE_TRANSACTION";
  }
}

async function creditUserBalanceAtomique({ userId, amount, transactionId, userName, creditField = "solde", type = "recharge_solde" }) {
  const payRef = db.collection("paiements_verifies").doc(transactionId);
  const userRef = db.collection("users").doc(userId);

  await db.runTransaction(async (tx) => {
    const paySnap = await tx.get(payRef);
    if (paySnap.exists) throw new DuplicateTransactionError();

    tx.set(payRef, {
      userId,
      userName: userName || "Utilisateur",
      merchantName: LEGACY_MERCHANT_NAME,
      montant: amount,
      transactionId,
      type,
      creditField,
      source: "whatsapp_baileys_render",
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    tx.update(userRef, {
      [creditField]: admin.firestore.FieldValue.increment(amount),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  });
}

async function activatePassFreeAtomique({ userId, hours, amount, transactionId, userName }) {
  const payRef = db.collection("paiements_verifies").doc(transactionId);
  const userRef = db.collection("users").doc(userId);
  const ms = hours * 60 * 60 * 1000;

  await db.runTransaction(async (tx) => {
    const paySnap = await tx.get(payRef);
    if (paySnap.exists) throw new DuplicateTransactionError();

    const userSnap = await tx.get(userRef);
    if (!userSnap.exists) throw new Error("USER_NOT_FOUND");

    const current = userSnap.data();
    let base = Date.now();
    if (current.passFreeUntil?.toDate) {
      const until = current.passFreeUntil.toDate().getTime();
      if (until > base) base = until;
    }

    const passFreeUntil = admin.firestore.Timestamp.fromDate(new Date(base + ms));

    tx.set(payRef, {
      userId,
      userName: userName || "Livreur",
      merchantName: LEGACY_MERCHANT_NAME,
      montant: amount,
      transactionId,
      type: "pass_free",
      passHours: hours,
      source: "whatsapp_baileys_render",
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    tx.update(userRef, {
      passFreeUntil,
      passFreeLastAmount: amount,
      passFreeLastHours: hours,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  });
}

async function processClientOrderPaymentAtomique({ clientId, clientName, amount, transactionId, orderId, merchantNameUsed, orderDetails, sock }) {
  const payRef = db.collection("paiements_verifies").doc(transactionId);
  const clientRef = db.collection("users").doc(clientId);

  const boutiqueNom = orderDetails?.nomBoutique || "la boutique";
  const itemName = orderDetails?.items?.[0]?.nom || "produit";

  await db.runTransaction(async (tx) => {
    const paySnap = await tx.get(payRef);
    if (paySnap.exists) throw new DuplicateTransactionError();

    tx.set(payRef, {
      clientId,
      clientName: clientName || "Client",
      merchantName: merchantNameUsed || LEGACY_MERCHANT_NAME,
      montant: amount,
      transactionId,
      type: "paiement_commande_dynamique",
      orderId: orderId || null,
      source: "whatsapp_baileys_render",
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    if (clientRef) {
      tx.set(clientRef, { dernierPaiementArticles: transactionId, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    }

    if (orderId) {
      const orderRef = db.collection("orders").doc(orderId);
      tx.update(orderRef, {
        status: "paye_ia_valide",
        paymentStatus: "payment_validated",
        paymentValidatedAt: admin.firestore.FieldValue.serverTimestamp(),
        paymentTransactionId: transactionId,
        inAppMessage: `✅ Paiement de votre commande (${itemName} - ${boutiqueNom}) validé avec succès !`,
        inAppMessageRead: false,
        inAppMessageAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
  });

  if (clientId && orderId) {
    await sendInAppNotification({
      userId: clientId,
      title: "Commande enregistrée",
      body: `Votre commande #${orderDetails?.orderId || orderId} a bien été enregistrée et payée. Mambo vous informera de l'évolution de votre livraison.`,
      type: "order_created",
      orderId,
    });
  }

  const vendeurId = orderDetails?.vendeurId || orderDetails?.vendorId;
  if (vendeurId) {
    const vendeurPhone = orderDetails?.telephoneVendeur || orderDetails?.vendorPhone;
    await sendInAppNotification({
      userId: vendeurId,
      title: `💰 Paiement reçu — ${boutiqueNom}`,
      body: `Le client ${clientName} a réglé ${amount} F pour "${itemName}". Consultez votre tableau de bord.`,
      type: "vendeur_order_paid",
      orderId: orderId || null,
      extra: { vendeurPhone: vendeurPhone || null, vendeurId },
    });
    if (sock) {
      await sendWhatsAppToVendor(sock, vendeurId, `🔔 *💰 Paiement reçu — ${boutiqueNom}*\n\nLe client ${clientName} a réglé ${amount} F pour "${itemName}". Consultez votre tableau de bord.`);
    }
  }
}

async function processClientCommissionAtomique({ clientId, clientName, amount, transactionId, orderId, courseId, assignedCoursierId, merchantNameUsed }) {
  const payRef = db.collection("paiements_verifies").doc(transactionId);

  await db.runTransaction(async (tx) => {
    const paySnap = await tx.get(payRef);
    if (paySnap.exists) throw new DuplicateTransactionError();

    tx.set(payRef, {
      clientId,
      clientName: clientName || "Client",
      merchantName: merchantNameUsed || LEGACY_MERCHANT_NAME,
      montant: amount,
      transactionId,
      type: "paiement_commission_coursier",
      orderId: orderId || null,
      courseId: courseId || null,
      assignedCoursierId: assignedCoursierId || null,
      source: "whatsapp_baileys_render",
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    if (orderId) {
      const orderRef = db.collection("orders").doc(orderId);
      tx.update(orderRef, {
        commissionPaid: true,
        commissionPaidAt: admin.firestore.FieldValue.serverTimestamp(),
        commissionTransactionId: transactionId,
        status: "ready_for_pickup",
        inAppMessage: "✅ Commission coursier validée. Passation autorisée.",
        inAppMessageRead: false,
        inAppMessageAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }

    if (courseId) {
      const courseRef = db.collection("courses").doc(courseId);
      tx.update(courseRef, {
        commissionPaid: true,
        commissionTransactionId: transactionId,
        paymentStatus: "payment_validated",
        status: "ready_for_pickup",
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }

    if (assignedCoursierId) {
      const coursierRef = db.collection("users").doc(assignedCoursierId);
      tx.update(coursierRef, {
        solde: admin.firestore.FieldValue.increment(amount),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
  });
}

// ==========================================
// 6. RELAIS WHATSAPP ET ÉCOUTE DES COURSES (CORRIGÉS)
// ==========================================
let isRelayActive = false;
let isCourseListenerActive = false;

function startInAppToWhatsAppRelay(sock) {
  if (isRelayActive) return;
  isRelayActive = true;

  db.collection("inAppMessages")
    .where("whatsappRelayed", "==", false)
    .onSnapshot((snap) => {
      snap.docChanges().forEach(async (change) => {
        if (change.type !== "added") return;
        const docId = change.doc.id;
        const msgData = change.doc.data();
        const { receiverId, title, body, text, vendeurPhone, type } = msgData;
        if (!receiverId) return;
        const msgBody = body || text || "";

        try {
          let targetJid = "";
          const userSnap = await db.collection("users").doc(receiverId).get();
          if (userSnap.exists) {
            const userData = userSnap.data();
            if (REQUIRE_VERIFIED_FOR_LIVREUR_RELAY && isLivreurRoleName(userData.role) && userData.phoneVerified !== true) {
              await db.collection("inAppMessages").doc(docId).update({
                whatsappRelayed: true,
                whatsappRelayError: "Numéro non vérifié",
                whatsappRelayedAt: admin.firestore.FieldValue.serverTimestamp(),
              });
              return;
            }
            if (userData.whatsappLid) {
              targetJid = userData.whatsappLid.includes("@") ? userData.whatsappLid : `${userData.whatsappLid}@lid`;
            } else if (userData.telephone || userData.phone) {
              const phone = toLocalCiPhone(userData.telephone || userData.phone);
              if (phone) targetJid = `225${phone}@s.whatsapp.net`;
            }
          }

          if (!targetJid && type === "vendeur_order_paid" && vendeurPhone) {
            const phone = toLocalCiPhone(vendeurPhone);
            if (phone) targetJid = `225${phone}@s.whatsapp.net`;
          }

          if (targetJid) {
            await safeSendMessage(sock, targetJid, { text: `🔔 *${title || "Mambo"}*\n\n${msgBody}` });
            await db.collection("inAppMessages").doc(docId).update({
              whatsappRelayed: true,
              whatsappRelayedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
          } else {
            // ✅ CORRECTION : On marque le message comme traité même si on n'a pas trouvé le numéro pour éviter les boucles infinies
            console.warn(`[Relais] Impossible d'envoyer à ${receiverId} : aucun numéro.`);
            await db.collection("inAppMessages").doc(docId).update({
              whatsappRelayed: true,
              whatsappRelayError: "Numéro introuvable",
              whatsappRelayedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
          }
        } catch (err) {
          console.warn("[Relais WhatsApp Error]:", err.message);
          // ✅ CORRECTION : On marque le message pour ne pas le perdre en cas de crash de WhatsApp
          await db.collection("inAppMessages").doc(docId).update({
            whatsappRelayed: true,
            whatsappRelayError: err.message,
            whatsappRelayedAt: admin.firestore.FieldValue.serverTimestamp(),
          }).catch(() => {});
        }
      });
    });
}

// ✅ NOUVEAU : ÉCOUTEUR DE STATUT DES COURSES (Big Brother)
// Envoie automatiquement un message WhatsApp au client quand la course change de statut, même si le livreur a fermé son app.
const courseStatusCache = new Map();

function listenToCourseStatusChanges() {
  if (isCourseListenerActive) return;
  isCourseListenerActive = true;

  db.collection("courses").onSnapshot((snapshot) => {
    snapshot.docChanges().forEach(async (change) => {
      if (change.type !== "modified" && change.type !== "added") return;

      const courseId = change.doc.id;
      const course = change.doc.data();
      const currentStatus = course.status;
      const previousStatus = courseStatusCache.get(courseId);

      courseStatusCache.set(courseId, currentStatus);

      // Au démarrage du serveur, on ignore les documents existants pour ne pas spammer
      if (change.type === "added" && !previousStatus) return;

      if (previousStatus === currentStatus) return;

      const clientId = course.clientId || course.clientUserId || course.userId;
      if (!clientId) return;

      let title = "";
      let body = "";

      if (currentStatus === "accepted") {
        title = "Livreur trouvé !";
        body = "Votre livreur a accepté la course et se dirige vers le point de ramassage.";
      } else if (currentStatus === "in_transit") {
        title = "Colis en route 🚚";
        body = "Votre livreur a récupéré votre colis et est en route vers la destination.";
      } else if (currentStatus === "arrived_at_client") {
        title = "Livreur arrivé 📍";
        body = "Votre livreur est arrivé à destination avec votre colis.";
      } else if (currentStatus === "completed") {
        title = "Livraison terminée ✅";
        body = "Votre commande a été livrée avec succès. Merci d'avoir choisi Mambo !";
      }

      if (title && body) {
        await sendInAppNotification({
          userId: clientId,
          title,
          body,
          type: `course_${currentStatus}`,
          courseId,
          orderId: course.orderId || course.linkedOrderId || null,
        });
      }
    });
  });
}

// ==========================================
// 7. CONNEXION BAILEYS ET GESTION DES MESSAGES
// ==========================================
async function connectToWhatsApp() {
  const { state, saveCreds } = await useFirestoreAuthState(db, "mambo_whatsapp_session");
  let version;
  try {
    const v = await fetchLatestWaWebVersion();
    version = v.version;
  } catch (_) {
    version = undefined;
  }

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: "silent" }),
    printQRInTerminal: false,
  });

  sock.ev.on("creds.update", saveCreds);

  if (!sock.authState.creds.registered) {
    const phoneNumber = "2250778073456";
    let pairingRequested = false;

    sock.ev.on("connection.update", async (update) => {
      const { connection } = update;
      if ((connection === "open" || connection === "connecting") && !pairingRequested && !sock.authState.creds.registered) {
        pairingRequested = true;
        setTimeout(async () => {
          try {
            const code = await sock.requestPairingCode(phoneNumber);
            console.log(`\n🔑 CODE D'APPAIRAGE WHATSAPP BUSINESS : ${code}\n`);
          } catch (err) {
            console.error("Erreur génération code d'appairage :", err.message);
          }
        }, 3000);
      }
    });
  }

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      const isLoggedOut = code === DisconnectReason.loggedOut;
      if (isLoggedOut) {
        try {
          const snapshot = await db.collection("mambo_whatsapp_session").get();
          const batch = db.batch();
          snapshot.docs.forEach((d) => batch.delete(d.ref));
          await batch.commit();
        } catch (e) {
          console.warn("Erreur nettoyage session Firestore :", e);
        }
        setTimeout(() => connectToWhatsApp(), 2000);
      } else {
        setTimeout(() => connectToWhatsApp(), 5000);
      }
    } else if (connection === "open") {
      console.log("✅ WhatsApp Business connecté et opérationnel !");
      // Démarrage des écouteurs une fois connecté
      startInAppToWhatsAppRelay(sock);
      listenToCourseStatusChanges();
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;

    for (const msg of messages) {
      if (msg.key.fromMe) continue;
      const remoteJid = msg.key.remoteJid;
      if (!remoteJid || remoteJid.endsWith("@g.us") || remoteJid.includes("status@broadcast")) continue;

      // Messages "MAMBO-XXXXXXXX" : vérification du numéro (traités ici, pas de suite)
      try {
        if (await handlePhoneVerificationMessage(sock, msg)) continue;
      } catch (verifErr) {
        console.error("[Vérif] Erreur :", verifErr.message);
        continue;
      }

      const currentLid = remoteJid.endsWith("@lid") ? remoteJid : null;
      const rawSenderNumber = remoteJid.replace(/@.*$/, "").replace(/\D/g, "");

      let realPhoneNumber = "";
      if (msg.key.participant && msg.key.participant.endsWith("@s.whatsapp.net")) {
        realPhoneNumber = msg.key.participant.replace(/@.*$/, "").replace(/\D/g, "");
      } else if (remoteJid.endsWith("@s.whatsapp.net")) {
        realPhoneNumber = remoteJid.replace(/@.*$/, "").replace(/\D/g, "");
      } else if (msg.key.remoteJidAlt && msg.key.remoteJidAlt.endsWith("@s.whatsapp.net")) {
        realPhoneNumber = msg.key.remoteJidAlt.replace(/@.*$/, "").replace(/\D/g, "");
      }

      if (!realPhoneNumber) {
        const resolvedPhone = await resolveSenderPhone(sock, msg);
        if (resolvedPhone) realPhoneNumber = resolvedPhone;
      }

      let userCheckSnap = { empty: true };

      userCheckSnap = await db.collection("users").where("whatsappLid", "==", remoteJid).limit(1).get();
      if (userCheckSnap.empty && rawSenderNumber) {
        userCheckSnap = await db.collection("users").where("whatsappLid", "==", rawSenderNumber).limit(1).get();
      }

      if (userCheckSnap.empty && realPhoneNumber) {
        const phoneVariants = getPhoneVariants(realPhoneNumber);
        for (const variant of phoneVariants) {
          let querySnap = await db.collection("users").where("telephone", "==", variant).limit(1).get();
          if (!querySnap.empty) { userCheckSnap = querySnap; break; }

          querySnap = await db.collection("users").where("phone", "==", variant).limit(1).get();
          if (!querySnap.empty) { userCheckSnap = querySnap; break; }

          querySnap = await db.collection("users").where("telephoneE164", "==", variant).limit(1).get();
          if (!querySnap.empty) { userCheckSnap = querySnap; break; }
        }
      }

      // (Ancien "Plan B" supprimé : il rattachait le LID de n'importe quel inconnu au premier compte sans LID.
      //  Le LID est désormais enregistré uniquement par la vérification MAMBO-XXXXXXXX ou un numéro reconnu.)

      if (userCheckSnap.empty) {
        continue;
      }

      const senderData = userCheckSnap.docs[0].data();
      const senderId = userCheckSnap.docs[0].id;
      const userDocRef = userCheckSnap.docs[0].ref;

      if (currentLid && (!senderData.whatsappLid || senderData.whatsappLid !== currentLid)) {
        await userDocRef.update({
          whatsappLid: currentLid,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }

      const isImage = msg.message?.imageMessage || msg.message?.extendedTextMessage?.contextInfo?.quotedMessage?.imageMessage;
      if (!isImage) {
        continue;
      }

      let base64Image = null;
      try {
        const buffer = await downloadMediaMessage(msg, "buffer", {}, { logger: pino({ level: "silent" }), reuploadRequest: sock.updateMediaMessage });
        base64Image = buffer.toString("base64");
      } catch (downloadErr) {
        console.error(`[Erreur Téléchargement Image] ❌`, downloadErr.message);
        await safeSendMessage(sock, remoteJid, { text: "⚠️ Impossible de lire la capture du reçu." });
        continue;
      }

      try {
        const userRole = String(senderData.role || "client").toLowerCase();
        const isLivreurOrCoursier =
          userRole.includes("livreur") ||
          userRole === "driver" ||
          userRole === "coursier" ||
          userRole.includes("rayonniste");
        const isVendeur =
          userRole.includes("vendeur") ||
          userRole.includes("boutique") ||
          userRole === "merchant" ||
          Boolean(senderData.nomBoutique || senderData.enseigne);

        let merchantAttendu = LEGACY_MERCHANT_NAME;
        let targetOrderId = null;
        let orderData = null;
        let courseId = null;
        let assignedCoursierId = null;

        if (!isLivreurOrCoursier && !isVendeur) {
          const ORDER_STATUSES = [
            "en_attente_paiement",
            "pending",
            "attente_livreur",
            "en_attente_commission",
            "en_preparation",
            "arrived_at_client",
            "paye_ia_valide",
            "en_attente_coursier",
          ];

          let orderSnap = await db
            .collection("orders")
            .where("clientId", "==", senderId)
            .where("status", "in", ORDER_STATUSES)
            .limit(1)
            .get();

          if (orderSnap.empty) {
            orderSnap = await db
              .collection("orders")
              .where("userId", "==", senderId)
              .where("status", "in", ORDER_STATUSES)
              .limit(1)
              .get();
          }

          if (orderSnap.empty) {
            continue;
          }

          orderData = orderSnap.docs[0].data();
          targetOrderId = orderSnap.docs[0].id;
          merchantAttendu =
            orderData.waveVendeur ||
            orderData.vendeurPhone ||
            orderData.vendorPhone ||
            LEGACY_MERCHANT_NAME;
          assignedCoursierId =
            orderData.coursierId || orderData.assignedCoursierId || null;
          courseId = orderData.courseId || orderData.linkedCourseId || null;
        }

        const dataIA = await callGeminiReceiptVerification({
          base64Image,
          merchantAttendu,
          montantAttendu: null,
        });

        if (!dataIA.isValid) {
          const reason =
            dataIA.rejectionReason ||
            (!dataIA.checklist?.isWaveReceipt
              ? "ce n'est pas un reçu Wave officiel"
              : !dataIA.checklist?.isStatusCompleted
                ? "transaction non complétée"
                : "reçu invalide");
          await safeSendMessage(sock, remoteJid, {
            text: `⚠️ *Reçu rejeté par sécurité*\n\nMotif : ${reason}.\n\nOuvrez Wave → Historique → partagez le *reçu complet*.`,
          });
          continue;
        }

        const montantRecu = Number(dataIA.detectedAmount || 0);
        const displayName =
          senderData.prenom ||
          senderData.nom ||
          senderData.nomComplet ||
          senderData.nomBoutique ||
          "Utilisateur";

        if (isLivreurOrCoursier) {
          const passFreeMatch = matchPassFreeAmount(montantRecu, senderData);
          if (passFreeMatch) {
            await activatePassFreeAtomique({
              userId: senderId,
              hours: passFreeMatch.hours,
              amount: passFreeMatch.amount,
              transactionId: dataIA.transactionId,
              userName: displayName,
            });
            await safeSendMessage(sock, remoteJid, {
              text: `⚡ *Pass Gratuit Activé !* (${passFreeMatch.hours}h validées).`,
            });
            continue;
          }

          await creditUserBalanceAtomique({
            userId: senderId,
            amount: montantRecu,
            transactionId: dataIA.transactionId,
            userName: displayName,
            creditField: "solde",
            type: "recharge_solde",
          });

          await safeSendMessage(sock, remoteJid, {
            text: `✅ *Recharge de solde validée !* +${montantRecu.toLocaleString()} F ajoutés à votre solde.`,
          });
          continue;
        }

        if (isVendeur && !orderData) {
          await creditUserBalanceAtomique({
            userId: senderId,
            amount: montantRecu,
            transactionId: dataIA.transactionId,
            userName: displayName,
            creditField: "jetons",
            type: "recharge_jetons",
          });
          await safeSendMessage(sock, remoteJid, {
            text: `🪙 *Jetons crédités !* +${montantRecu.toLocaleString()} jetons.`,
          });
          continue;
        }

        if (!orderData) {
          await safeSendMessage(sock, remoteJid, {
            text: "⚠️ Aucune commande en attente trouvée pour votre compte.",
          });
          continue;
        }

        const isSuper =
          String(orderData.type || "").toLowerCase() === "supermarche" ||
          orderData.status === "en_attente_commission";
        const isCommissionPayment = montantRecu === 500 && isSuper;

        if (isCommissionPayment) {
          await processClientCommissionAtomique({
            clientId: orderData.clientId || senderId,
            clientName: orderData.clientName || displayName || "Client",
            amount: montantRecu,
            transactionId: dataIA.transactionId,
            orderId: targetOrderId,
            courseId,
            assignedCoursierId,
            merchantNameUsed: merchantAttendu,
          });

          await safeSendMessage(sock, remoteJid, {
            text: `✅ *COMMISSION COURSIER VALIDÉE (500 F)*\n\nPassation autorisée.`,
          });
          continue;
        }

        const orderAmount = Number(orderData.amount ?? orderData.prix ?? 0);
        if (orderAmount > 0 && montantRecu !== orderAmount) {
          await safeSendMessage(sock, remoteJid, {
            text: `⚠️ *Montant incorrect*\n\nReçu : *${montantRecu.toLocaleString()} F*\nCommande : *${orderAmount.toLocaleString()} F*`,
          });
          continue;
        }

        await processClientOrderPaymentAtomique({
          clientId: orderData.clientId || senderId,
          clientName: orderData.clientName || displayName || "Client",
          amount: montantRecu,
          transactionId: dataIA.transactionId,
          orderId: targetOrderId,
          merchantNameUsed: merchantAttendu,
          orderDetails: orderData,
          sock,
        });

        await safeSendMessage(sock, remoteJid, {
          text: `✅ *PAIEMENT VALIDÉ (${montantRecu.toLocaleString()} F)*\n\nCommande prise en charge !`,
        });

      } catch (dbErr) {
        if (dbErr instanceof DuplicateTransactionError || dbErr.code === "DUPLICATE_TRANSACTION") {
          await safeSendMessage(sock, remoteJid, {
            text: "⚠️ *Sécurité anti-fraude* : Ce reçu Wave a déjà été utilisé.",
          });
        } else {
          console.error("❌ [Erreur Traitement Reçu] :", dbErr);
          await safeSendMessage(sock, remoteJid, {
            text: "⚠️ Erreur technique lors de la validation du reçu. Réessayez.",
          });
        }
      }
    }
  });
}