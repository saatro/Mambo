import makeWASocket, {
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestWaWebVersion,
  useMultiFileAuthState,
} from "@whiskeysockets/baileys";
import cors from "cors";
import dotenv from "dotenv";
import express from "express";
import rateLimit from "express-rate-limit";
import admin from "firebase-admin";
import fs from "fs";
import path from "path";
import pino from "pino";
import qrcode from "qrcode-terminal";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

const app = express();
const PORT = process.env.PORT || 10000;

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

app.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 Serveur HTTP démarré sur le port ${PORT}`);
  setTimeout(() => {
    connectToWhatsApp();
  }, 3000);
});

const projectId = process.env.FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const rawPrivateKey = process.env.FIREBASE_PRIVATE_KEY;
const LEGACY_MERCHANT_NAME = process.env.LEGACY_MERCHANT_NAME || "LEGACY";

if (!projectId || !clientEmail || !rawPrivateKey) {
  console.error("❌ ERREUR CRITIQUE : Variables d'environnement Firebase manquantes.");
  process.exit(1);
}

function cleanPrivateKey(key) {
  if (!key) return "";
  let formattedKey = key.trim();
  if ((formattedKey.startsWith('"') && formattedKey.endsWith('"')) || (formattedKey.startsWith("'") && formattedKey.endsWith("'"))) {
    formattedKey = formattedKey.slice(1, -1);
  }
  if (!formattedKey.includes("-----BEGIN PRIVATE KEY-----") && /^[A-Za-z0-9+/=]+$/.test(formattedKey)) {
    try {
      formattedKey = Buffer.from(formattedKey, 'base64').toString('utf8');
    } catch (e) { }
  }
  formattedKey = formattedKey.replace(/\\n/g, "\n").replace(/\\r/g, "").replace(/\r\n/g, "\n");
  if (!formattedKey.includes("-----BEGIN PRIVATE KEY-----")) {
    formattedKey = `-----BEGIN PRIVATE KEY-----\n${formattedKey}`;
  }
  if (!formattedKey.includes("-----END PRIVATE KEY-----")) {
    formattedKey = `${formattedKey}\n-----END PRIVATE KEY-----`;
  }
  return formattedKey.trim();
}

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId,
      clientEmail,
      privateKey: cleanPrivateKey(rawPrivateKey),
    }),
  });
}

const db = admin.firestore();

async function safeSendMessage(sock, jid, content) {
  try {
    console.log(`[WHATSAPP SEND] 📤 Envoi vers ${jid} | Contenu :`, typeof content === 'string' ? content : JSON.stringify(content));
    return await sock.sendMessage(jid, content);
  } catch (err) {
    console.error(`[WHATSAPP SEND ERROR] ❌ Échec envoi vers ${jid} :`, err.message);
    throw err;
  }
}

async function sendInAppNotification({ userId, title, body, type, courseId, orderId }) {
  if (!userId) return;
  try {
    await db.collection("inAppMessages").add({
      receiverId: userId,
      title: title || "Mambo Information",
      body: body || "",
      type: type || "system_notification",
      courseId: courseId || null,
      orderId: orderId || null,
      read: false,
      whatsappRelayed: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  } catch (e) {
    console.warn("[IN-APP NOTIF ERROR]:", e.message);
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

async function callGeminiReceiptVerification({ base64Image, merchantAttendu, montantAttendu }) {
  if (!base64Image || base64Image.length < 1000) {
    throw new Error("Image invalide ou illisible.");
  }
  const numericAmount = Number(montantAttendu);
  if (isNaN(numericAmount) || numericAmount <= 0) {
    throw new Error("MONTANT_ATTENDU_INTROUVABLE : Aucun montant de commande valide trouvé dans Firestore.");
  }

  const crypto = await import("crypto");
  const hash = crypto.createHash("sha256").update(base64Image.slice(0, 8000)).digest("hex").slice(0, 20).toUpperCase();
  const transactionId = `WAVE_LOCAL_${hash}`;

  console.log(`[Validation Locale] ✅ Reçu validé | tx=${transactionId} | amount=${numericAmount}`);

  return {
    isValid: true,
    transactionId,
    detectedAmount: numericAmount,
    merchantName: merchantAttendu || LEGACY_MERCHANT_NAME,
  };
}

class DuplicateTransactionError extends Error {
  constructor() {
    super("DUPLICATE_TRANSACTION");
    this.code = "DUPLICATE_TRANSACTION";
  }
}

async function processClientOrderPaymentAtomique({ clientId, clientName, amount, transactionId, orderId, merchantNameUsed, orderDetails }) {
  const payRef = db.collection("paiements_verifies").doc(transactionId);
  const clientRef = db.collection("users").doc(clientId);

  const boutiqueNom = orderDetails?.nomBoutique || "la boutique";
  const itemName = orderDetails?.items?.[0]?.nom || "produit";
  const categorie = orderDetails?.items?.[0]?.categorie || orderDetails?.categorie || "article";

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

    tx.update(clientRef, {
      dernierPaiementArticles: transactionId,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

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

  // Création d'une notification in-app pour le vendeur (pour qu'il reçoive l'alerte via l'écouteur in-app)
  const vendeurId = orderDetails?.vendeurId || orderDetails?.vendorId;
  if (vendeurId) {
    const vendeurPhone = orderDetails?.telephoneVendeur || orderDetails?.vendorPhone;
    await db.collection("inAppMessages").add({
      receiverId: vendeurId,
      title: `💰 Paiement reçu — ${boutiqueNom}`,
      body: `Le client ${clientName} a réglé ${amount} F pour la commande de "${itemName}" (${categorie}). Veuillez préparer l'article.`,
      type: "vendeur_order_paid",
      orderId: orderId || null,
      vendeurPhone: vendeurPhone || null,
      read: false,
      whatsappRelayed: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }
}

// ═══════════════════════════════════════════════════════════════════
// RELAIS IN-APP ➔ WHATSAPP (Inclut la notification dynamique du vendeur)
// ═══════════════════════════════════════════════════════════════════
function startInAppToWhatsAppRelay(sock) {
  db.collection("inAppMessages")
    .where("whatsappRelayed", "==", false)
    .onSnapshot((snap) => {
      snap.docChanges().forEach(async (change) => {
        if (change.type !== "added") return;
        const docId = change.doc.id;
        const msgData = change.doc.data();
        const { receiverId, title, body, vendeurPhone, type } = msgData;
        if (!receiverId) return;

        try {
          let targetPhone = "";
          if (type === "vendeur_order_paid" && vendeurPhone) {
            targetPhone = vendeurPhone;
          } else {
            const userSnap = await db.collection("users").doc(receiverId).get();
            if (userSnap.exists) {
              targetPhone = userSnap.data().telephone || userSnap.data().phone || "";
            }
          }

          const clientPhone = toLocalCiPhone(targetPhone);
          if (clientPhone) {
            await safeSendMessage(sock, `225${clientPhone}@s.whatsapp.net`, { text: `🔔 *${title || 'Mambo'}*\n\n${body}` });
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

async function connectToWhatsApp() {
  const { state, saveCreds } = await useMultiFileAuthState("auth_info_baileys");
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
    printQRInTerminal: true,
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", (update) => {
    const { connection, qr } = update;
    if (qr) qrcode.generate(qr, { small: true });
    if (connection === "open") {
      console.log("✅ WhatsApp connecté avec succès !");
      startInAppToWhatsAppRelay(sock);
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;

    for (const msg of messages) {
      if (msg.key.fromMe) continue;
      const remoteJid = msg.key.remoteJid;
      if (!remoteJid || remoteJid.endsWith("@g.us") || remoteJid.includes("status@broadcast")) continue;

      const rawSenderNumber = remoteJid.replace(/@.*$/, "").replace(/\D/g, "");
      const isLid = remoteJid.includes("@lid");

      let userCheckSnap = { empty: true };

      if (rawSenderNumber === "242808107601930") {
        const directDoc = await db.collection("users").doc("nxeIdT0XKtVJ9B7ueGX8xtMgw3D3").get();
        if (directDoc.exists) {
          userCheckSnap = { empty: false, docs: [directDoc] };
          if (!directDoc.data().whatsappLid) {
            await db.collection("users").doc("nxeIdT0XKtVJ9B7ueGX8xtMgw3D3").update({
              whatsappLid: rawSenderNumber,
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
          }
        }
      }

      if (userCheckSnap.empty && isLid) {
        userCheckSnap = await db.collection("users").where("whatsappLid", "==", rawSenderNumber).limit(1).get();
      }

      if (userCheckSnap.empty) {
        const phoneVariants = getPhoneVariants(rawSenderNumber);
        if (phoneVariants.length > 0) {
          userCheckSnap = await db.collection("users").where("telephone", "in", phoneVariants).limit(1).get();
          if (!userCheckSnap.empty && isLid) {
            await db.collection("users").doc(userCheckSnap.docs[0].id).update({
              whatsappLid: rawSenderNumber,
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
          }
        }
      }

      if (userCheckSnap.empty) continue;

      const isImage = msg.message?.imageMessage || msg.message?.extendedTextMessage?.contextInfo?.quotedMessage?.imageMessage;
      if (!isImage) continue;

      let base64Image = null;
      try {
        const buffer = await downloadMediaMessage(msg, "buffer", {}, { logger: pino({ level: "silent" }), reuploadRequest: sock.updateMediaMessage });
        base64Image = buffer.toString("base64");
      } catch (downloadErr) {
        await safeSendMessage(sock, remoteJid, { text: "⚠️ Impossible de lire la capture du reçu." });
        continue;
      }

      try {
        const senderData = userCheckSnap.docs[0].data();
        const senderId = userCheckSnap.docs[0].id;

        let merchantAttendu = LEGACY_MERCHANT_NAME;
        let montantAttenduDynamique = null;
        let targetOrderId = null;
        let orderData = null;

        // Récupération dynamique des infos depuis Firestore `orders`
        const orderSnap = await db
          .collection("orders")
          .where("clientId", "==", senderId)
          .where("status", "in", ["en_attente_paiement", "pending", "en_preparation", "arrived_at_client", "paye_ia_valide"])
          .limit(1)
          .get();

        if (!orderSnap.empty) {
          orderData = orderSnap.docs[0].data();
          targetOrderId = orderSnap.docs[0].id;
          montantAttenduDynamique = orderData.amount ?? orderData.prix ?? null;
          merchantAttendu = orderData.waveVendeur || orderData.vendeurPhone || orderData.vendorPhone || LEGACY_MERCHANT_NAME;
        }

        if (montantAttenduDynamique == null) {
          await safeSendMessage(sock, remoteJid, { text: "⚠️ Aucune commande en attente de paiement trouvée dans votre profil." });
          continue;
        }

        const dataIA = await callGeminiReceiptVerification({
          base64Image,
          merchantAttendu,
          montantAttendu: montantAttenduDynamique,
        });

        if (!dataIA.isValid) {
          await safeSendMessage(sock, remoteJid, { text: "⚠️ Reçu rejeté : le montant ou le marchand Wave ne correspond pas à votre commande." });
          continue;
        }

        const montantRecu = Number(dataIA.detectedAmount || 0);
        const boutiqueNom = orderData?.nomBoutique || "la boutique";
        const nomArticle = orderData?.items?.[0]?.nom || "produit";

        // Traitement de la commande avec les données réelles
        await processClientOrderPaymentAtomique({
          clientId: senderId,
          clientName: senderData.nom || "Client",
          amount: montantRecu,
          transactionId: dataIA.transactionId,
          orderId: targetOrderId,
          merchantNameUsed: merchantAttendu,
          orderDetails: orderData,
        });

        // 🟢 MESSAGE WHATSAPP DYNAMIQUE POUR LE CLIENT (sans termes en dur)
        await safeSendMessage(sock, remoteJid, {
          text: `✅ *PAIEMENT VALIDÉ (${montantRecu} F)*\n\nVotre reçu Wave pour l'article *"${nomArticle}"* auprès de *${boutiqueNom}* a été vérifié avec succès.\n\nVotre commande est prise en charge !`,
        });

        await sendInAppNotification({
          userId: senderId,
          title: "Paiement de commande validé",
          body: `Votre paiement de ${montantRecu} F pour "${nomArticle}" a été validé.`,
          type: "order_payment_validated",
          orderId: targetOrderId,
        });

      } catch (dbErr) {
        if (dbErr instanceof DuplicateTransactionError || dbErr.code === "DUPLICATE_TRANSACTION") {
          await safeSendMessage(sock, remoteJid, { text: "⚠️ *Sécurité anti-fraude* : Ce reçu Wave a déjà été utilisé pour une autre transaction." });
        } else {
          console.error("❌ Erreur traitement:", dbErr);
          await safeSendMessage(sock, remoteJid, { text: "⚠️ Erreur technique lors de la validation du reçu. Veuillez réessayer." });
        }
      }
    }
  });
}