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
import path from "path";
import pino from "pino";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

// Alias GeniusPay (pk_ + sk_)
process.env.GENIUSPAY_API_KEY = process.env.GENIUSPAY_API_KEY || process.env.GENIUSPAY_PUBLIC_KEY;
process.env.GENIUSPAY_API_SECRET = process.env.GENIUSPAY_API_SECRET || process.env.GENIUSPAY_SECRET_KEY;

const app = express();
const PORT = process.env.PORT || 10000;

// 🛡️ CONFIGURATION PROXY RENDER (POUR RATE LIMIT)
app.set("trust proxy", 1);

// ==========================================
// 2. CONFIGURATION DE LA SÉCURITÉ ET DES CORS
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
app.use(express.json({ limit: "12mb" }));

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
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
        generationConfig: {
          temperature: 0.0,
        },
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

    const secretKey =
      process.env.GENIUSPAY_API_SECRET ||
      process.env.GENIUSPAY_SECRET_KEY;

    const apiUrl = (process.env.GENIUSPAY_API_URL || "https://pay.genius.ci/api/v1/merchant").replace(/\/$/, "");

    if (!secretKey) {
      console.error("[GeniusPay] Clé secrète absente des variables d'environnement.");
      return res.status(500).json({
        success: false,
        error: "Clé secrète GeniusPay non configurée sur le serveur (GENIUSPAY_API_SECRET).",
      });
    }

    const allowedTypes = ["order", "recharge_solde", "commission"];
    const type = allowedTypes.includes(paymentType) ? paymentType : "order";
    const metaUserId = userId || req.user?.uid || null;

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
      },
      metadata: {
        order_id: String(orderId),
        payment_type: type,
        user_id: metaUserId,
      },
    };

    console.log(`[GeniusPay] POST ${apiUrl}/payments`, JSON.stringify(payload));

    const response = await fetch(`${apiUrl}/payments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": secretKey,
        "X-API-Secret": secretKey,
        "Authorization": `Bearer ${secretKey}`,
      },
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
        data?.message ||
        data?.error ||
        data?.errors?.[0]?.message ||
        data?.errors?.[0] ||
        `Erreur HTTP ${response.status} GeniusPay`;
      const errMsg =
        typeof rawErr === "string"
          ? rawErr
          : rawErr && typeof rawErr === "object"
            ? rawErr.message || JSON.stringify(rawErr)
            : String(rawErr);
      throw new Error(errMsg);
    }

    const paymentUrl =
      data?.data?.checkout_url ||
      data?.data?.payment_url ||
      data?.checkout_url ||
      data?.payment_url ||
      data?.link ||
      data?.url;

    if (!paymentUrl) {
      throw new Error(`Aucune URL de paiement dans la réponse GeniusPay : ${rawText.substring(0, 300)}`);
    }

    console.log("[GeniusPay] ✅ URL générée :", paymentUrl);
    return res.status(200).json({ success: true, paymentUrl });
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

    if (event?.status === "success" || event?.status === "completed" || event?.event === "payment.success") {
      const meta = event?.metadata || event?.data?.metadata || {};
      const orderId = meta.order_id || event?.order_id || event?.data?.metadata?.order_id;
      const paymentType = meta.payment_type || event?.payment_type || "order";
      const metaUserId = meta.user_id || event?.user_id || null;
      const transactionId = event?.transaction_id || event?.id || event?.data?.id;
      const paidAmount = Number(event?.amount || event?.data?.amount || 0);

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

      if (orderId) {
        const payRef = db.collection("paiements_verifies").doc(String(transactionId || `GP_${orderId}`));
        const orderRef = db.collection("orders").doc(orderId);

        let alreadyProcessed = false;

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
        if (!alreadyProcessed) {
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

app.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 Serveur HTTP démarré sur le port ${PORT}`);
  setTimeout(() => {
    connectToWhatsApp();
  }, 3000);
});

// ==========================================
// 3. INITIALISATION DE FIREBASE ADMIN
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
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      throw new Error(`Erreur API Gemini (${response.status}). Renvoyez une capture nette du reçu Wave.`);
    }

    const json = await response.json();
    const parts = json?.candidates?.[0]?.content?.parts;
    rawText =
      (Array.isArray(parts) && parts.map((p) => p.text || "").join("")) ||
      json?.candidates?.[0]?.content?.parts?.[0]?.text ||
      "";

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

  const detectedAmount =
    parsed?.detectedAmount != null ? Number(parsed.detectedAmount) : null;

  let transactionId =
    (parsed?.transactionId && String(parsed.transactionId).trim()) || null;

  if (!transactionId || transactionId.length < 4) {
    const crypto = await import("crypto");
    const hash = crypto
      .createHash("sha256")
      .update(base64Image.slice(0, 8000) + String(detectedAmount || 0))
      .digest("hex")
      .slice(0, 20)
      .toUpperCase();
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
    rejectionReason:
      parsed?.rejectionReason ||
      (!amountMatches ? `montant extrait (${detectedAmount}) ≠ commande (${amountHint})` : null),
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
      tx.set(clientRef, {
        dernierPaiementArticles: transactionId,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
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

  // 🔔 Notification de confirmation de commande envoyée APRÈS paiement Wave validé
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
      await sendWhatsAppToVendor(
        sock,
        vendeurId,
        `🔔 *💰 Paiement reçu — ${boutiqueNom}*\n\nLe client ${clientName} a réglé ${amount} F pour "${itemName}". Consultez votre tableau de bord.`
      );
    }
  }
}

async function processClientCommissionAtomique({
  clientId,
  clientName,
  amount,
  transactionId,
  orderId,
  courseId,
  assignedCoursierId,
  merchantNameUsed,
}) {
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

function startInAppToWhatsAppRelay(sock) {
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
            await safeSendMessage(sock, targetJid, {
              text: `🔔 *${title || "Mambo"}*\n\n${msgBody}`,
            });
            await db.collection("inAppMessages").doc(docId).update({
              whatsappRelayed: true,
              whatsappRelayedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
          }
        } catch (err) {
          console.warn("[Relais WhatsApp Error]:", err.message);
        }
      });
    });
}

// ==========================================
// 6. CONNEXION BAILEYS ET GESTION DES MESSAGES
// ==========================================
async function connectToWhatsApp() {
  // Utilisation de Firestore pour la persistance des sessions sur Render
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
        // Nettoyage de la session Firestore si déconnecté de force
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
      startInAppToWhatsAppRelay(sock);
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;

    for (const msg of messages) {
      if (msg.key.fromMe) continue;
      const remoteJid = msg.key.remoteJid;
      if (!remoteJid || remoteJid.endsWith("@g.us") || remoteJid.includes("status@broadcast")) continue;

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

      if (userCheckSnap.empty && currentLid) {
        try {
          const fallbackSnap = await db.collection("users")
            .where("whatsappLid", "==", "")
            .orderBy("updatedAt", "desc")
            .limit(1)
            .get();

          if (!fallbackSnap.empty) {
            userCheckSnap = fallbackSnap;
          } else {
            const fallbackSnap2 = await db.collection("users")
              .where("whatsappLid", "==", "")
              .limit(1)
              .get();
            if (!fallbackSnap2.empty) {
              userCheckSnap = fallbackSnap2;
            }
          }
        } catch (planBErr) {
          console.warn("[Plan B Warning]:", planBErr.message);
        }
      }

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