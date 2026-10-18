// ==========================================
// 1. IMPORTATION DES LIBRAIRIES ET MODULES
// ==========================================
import makeWASocket, {
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestWaWebVersion,
  useMultiFileAuthState,
} from "@whiskeysockets/baileys"; // Bibliothèque pour interagir avec l'API WhatsApp Web
import cors from "cors";            // Middleware pour gérer les accès inter-origines (CORS)
import dotenv from "dotenv";        // Chargement des variables d'environnement depuis le fichier .env
import express from "express";      // Framework pour créer le serveur HTTP et les routes API
import rateLimit from "express-rate-limit"; // Protection contre le spam et les attaques par force brute
import admin from "firebase-admin"; // SDK Firebase Admin pour dialoguer avec Firestore et l'Auth
import fs from "fs";                // Module natif Node.js pour manipuler le système de fichiers
import path from "path";            // Module natif pour gérer les chemins de fichiers
import pino from "pino";            // Bibliothèque de journalisation (logs) légère

// Chargement explicite des variables d'environnement
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

// Initialisation de l'application Express et du port d'écoute (par défaut 10000 sur Render)
const app = express();
const PORT = process.env.PORT || 10000;

// ==========================================
// 2. CONFIGURATION DE LA SÉCURITÉ ET DES CORS
// ==========================================
// Récupération des origines autorisées définies dans l'environnement
const ALLOWED_ORIGINS = (process.env.CORS_ALLOWED_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

// Paramétrage des règles CORS pour les requêtes HTTP entrantes
const corsOptions = {
  origin(origin, callback) {
    if (!origin) return callback(null, true); // Autorise les requêtes sans origine (Postman, scripts serveurs)
    if (ALLOWED_ORIGINS.length === 0) return callback(null, true); // Si aucune restriction, tout est permis
    if (ALLOWED_ORIGINS.includes(origin)) return callback(null, true); // Autorise si l'origine est dans la liste
    return callback(new Error(`Origine non autorisée par CORS : ${origin}`));
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
};

// Application des middlewares de sécurité et de parsing JSON
app.use(cors(corsOptions));
app.options("*", cors(corsOptions));
app.use(express.json({ limit: "12mb" })); // Limite la taille des payloads JSON reçus (utile pour les images en base64)

// Limitation du nombre de requêtes par IP pour éviter les abus (Rate Limiter)
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // Fenêtre de 15 minutes
  max: 100,                 // Maximum 100 requêtes par IP
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    status: 429,
    error: "Trop de requêtes effectuées depuis cette adresse IP, veuillez réessayer plus tard.",
  },
});
app.use(limiter);

// Route racine de test pour vérifier que le service tourne
app.get("/", (req, res) => {
  res.status(200).send("🤖 Bot WhatsApp Mambo — Service opérationnel !");
});

// Route de health check (utilisée par les hébergeurs pour s'assurer que le serveur est en vie)
app.get("/health", (req, res) => {
  res.status(200).json({ status: "OK", timestamp: new Date().toISOString() });
});

// ==========================================
// ROUTE EXTRACTION CNI VIA GEMINI (BACKEND)
// ==========================================
app.post("/api/extract-cni", async (req, res) => {
  try {
    const { imageBase64, mimeType } = req.body;

    if (!imageBase64) {
      return res.status(400).json({ success: false, error: "Image manquante." });
    }

    const apiKey =
      process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_API_KEY ||
      process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
      process.env.REACT_APP_GEMINI_API_KEY;

    if (!apiKey) {
      return res.status(500).json({ success: false, error: "Clé API Gemini non configurée sur le serveur." });
    }

    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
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

// Démarrage du serveur HTTP, suivi du lancement du bot WhatsApp après 3 secondes
app.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 Serveur HTTP démarré sur le port ${PORT}`);
  setTimeout(() => {
    connectToWhatsApp();
  }, 3000);
});

// ==========================================
// 3. INITIALISATION DE FIREBASE ADMIN
// ==========================================
const projectId = process.env.FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const rawPrivateKey = process.env.FIREBASE_PRIVATE_KEY;
const LEGACY_MERCHANT_NAME = process.env.LEGACY_MERCHANT_NAME || "LEGACY";

// Vérification critique de la présence des identifiants Firebase dans le .env
if (!projectId || !clientEmail || !rawPrivateKey) {
  console.error("❌ ERREUR CRITIQUE : Variables d'environnement Firebase manquantes.");
  process.exit(1);
}

if (
  !process.env.GEMINI_API_KEY &&
  !process.env.GOOGLE_API_KEY &&
  !process.env.GOOGLE_GENERATIVE_AI_API_KEY
) {
  console.warn(
    "⚠️ ATTENTION : GEMINI_API_KEY absent — la vérification des reçus Wave sera refusée."
  );
}

// Fonction de nettoyage et formatage de la clé privée Firebase (gestion des retours à la ligne \n)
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

// Initialisation effective de l'application Firebase Admin si elle n'est pas déjà lancée
if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId,
      clientEmail,
      privateKey: cleanPrivateKey(rawPrivateKey),
    }),
  });
}

// Instance de base de données Firestore
const db = admin.firestore();

// ==========================================
// 4. FONCTIONS UTILITAIRES & LOGIQUE WHATSAPP
// ==========================================

// Envoi sécurisé d'un message WhatsApp via la socket Baileys avec logs de traçabilité
async function safeSendMessage(sock, jid, content) {
  try {
    console.log(`[WHATSAPP SEND] 📤 Envoi vers ${jid} | Contenu :`, typeof content === 'string' ? content : JSON.stringify(content));
    return await sock.sendMessage(jid, content);
  } catch (err) {
    console.error(`[WHATSAPP SEND ERROR] ❌ Échec envoi vers ${jid} :`, err.message);
    throw err;
  }
}

// Notification in-app unifiée (compatible VendeurInbox, CartPage, relais WhatsApp)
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
    console.log(`[IN-APP NOTIF] 📝 ${userId} | ${type || "system"}`);
  } catch (e) {
    console.warn("[IN-APP NOTIF ERROR]:", e.message);
  }
}

// Envoi d'une alerte WhatsApp directe au vendeur (utilise son LID ou son numéro standard)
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
      console.log(`[WHATSAPP VENDEUR DIRECT] 📤 Envoyé vers ${targetJid}`);
    }
  } catch (err) {
    console.warn("[WhatsApp Vendeur Direct Error]:", err.message);
  }
}

// Nettoyage d'un numéro de téléphone brut (retire les caractères non numériques et le préfixe pays)
function sanitizePhoneNumber(rawInput) {
  if (!rawInput) return "";
  let digits = String(rawInput).replace(/[^0-9]/g, "");
  if (digits.startsWith("225") && digits.length >= 12) {
    digits = digits.slice(3);
  }
  return digits;
}

// Génération de variantes de numéros de téléphone pour sécuriser les recherches en base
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

// Conversion au format local ivoirien standard (10 chiffres commençant par 0)
function toLocalCiPhone(raw) {
  let d = sanitizePhoneNumber(raw);
  if (!d) return "";
  if (d.length === 10 && d.startsWith("0")) return d;
  if (d.length === 9) return "0" + d;
  if (d.length >= 8 && d.length <= 10) return d.startsWith("0") ? d : "0" + d;
  return d;
}

// ==========================================
// 5. TRAITEMENT ET VALIDATION DES REÇUS WAVE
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

/**
 * Vérification réelle via Gemini Vision (API REST).
 * Extrait montant, transactionId, statut depuis la capture Wave.
 */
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
    console.error("❌ GEMINI_API_KEY manquant — vérification IA impossible.");
    throw new Error("Configuration IA manquante. Contactez l'assistance Mambo.");
  }

  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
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
  console.log(`🔍 Gemini Vision (${model}) | marchand=${merchantHint} | montantAttendu=${amountHint}`);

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
      const errBody = await response.text().catch(() => "");
      console.error(`❌ Gemini HTTP ${response.status}:`, errBody.slice(0, 400));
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
    console.error("❌ Échec appel Gemini:", fetchErr.message);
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
    console.error("❌ JSON Gemini invalide:", rawText.slice(0, 500));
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
    console.warn(`[Gemini] transactionId manquant → fallback ${transactionId}`);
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

  if (!isValid) {
    console.warn("[Gemini] Reçu rejeté:", parsed?.rejectionReason || checklist, {
      detectedAmount,
      amountHint,
      amountMatches,
    });
  } else {
    console.log(`[Gemini] ✅ tx=${transactionId} | amount=${detectedAmount}`);
  }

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

// Erreur personnalisée gérant les tentatives de double utilisation d'un même reçu (Anti-fraude)
class DuplicateTransactionError extends Error {
  constructor() {
    super("DUPLICATE_TRANSACTION");
    this.code = "DUPLICATE_TRANSACTION";
  }
}

/** Crédit solde livreur / jetons vendeur (anti-doublon sur transactionId) */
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

/** Activation Pass Gratuit livreur */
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

// Enregistrement atomique de la transaction dans Firestore et mise à jour de la commande
async function processClientOrderPaymentAtomique({ clientId, clientName, amount, transactionId, orderId, merchantNameUsed, orderDetails, sock }) {
  const payRef = db.collection("paiements_verifies").doc(transactionId);
  const clientRef = db.collection("users").doc(clientId);

  const boutiqueNom = orderDetails?.nomBoutique || "la boutique";
  const itemName = orderDetails?.items?.[0]?.nom || "produit";
  const categorie = orderDetails?.items?.[0]?.categorie || orderDetails?.categorie || "article";

  console.log(`[Firestore Transaction] 🔄 Début de l'enregistrement atomique du paiement (Order ID: ${orderId})`);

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

  console.log(`[Firestore Transaction] ✅ Paiement enregistré et commande ${orderId} passée à 'paye_ia_valide'`);

  const vendeurId = orderDetails?.vendeurId || orderDetails?.vendorId;
  if (vendeurId) {
    const vendeurPhone = orderDetails?.telephoneVendeur || orderDetails?.vendorPhone;
    await sendInAppNotification({
      userId: vendeurId,
      title: `💰 Paiement reçu — ${boutiqueNom}`,
      body: `Le client ${clientName} a réglé ${amount} F pour "${itemName}" (${categorie}). Consultez votre tableau de bord.`,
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

/** Commission 500 F — coursier rayonniste (supermarché uniquement) */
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
        inAppMessage:
          "✅ Commission coursier validée. Passation autorisée.",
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

// Écouteur en temps réel des messages in-app non relayés pour les envoyer sur WhatsApp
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
            console.log(`[Relais WhatsApp] 📨 Message in-app relayé avec succès vers ${targetJid}`);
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
    printQRInTerminal: false,
  });

  sock.ev.on("creds.update", saveCreds);

  if (!sock.authState.creds.registered) {
    const phoneNumber = "2250778073456";
    setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(phoneNumber);
        console.log(`\n🔑 CODE D'APPAIRAGE WHATSAPP BUSINESS : ${code}\n`);
      } catch (err) {
        console.error("Erreur génération code d'appairage :", err);
      }
    }, 4000);
  }

  sock.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === "close") {
      console.log("🔌 Connexion WhatsApp fermée. Raison :", lastDisconnect?.error?.output?.statusCode);
      const code = lastDisconnect?.error?.output?.statusCode;
      const isLoggedOut = code === DisconnectReason.loggedOut;
      if (isLoggedOut) {
        const authPath = path.resolve(process.cwd(), "auth_info_baileys");
        if (fs.existsSync(authPath)) fs.rmSync(authPath, { recursive: true, force: true });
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

      const rawSenderNumber = remoteJid.replace(/@.*$/, "").replace(/\D/g, "");

      console.log(`\n----------------------------------------`);
      console.log(`[WHATSAPP MESSAGE REÇU] 📩 De : ${rawSenderNumber} (JID: ${remoteJid})`);

      let userCheckSnap = { empty: true };

      userCheckSnap = await db.collection("users").where("whatsappLid", "==", remoteJid).limit(1).get();
      if (userCheckSnap.empty && rawSenderNumber) {
        userCheckSnap = await db.collection("users").where("whatsappLid", "==", rawSenderNumber).limit(1).get();
      }

      if (userCheckSnap.empty) {
        const phoneVariants = getPhoneVariants(rawSenderNumber);
        if (phoneVariants.length > 0) {
          userCheckSnap = await db.collection("users").where("telephone", "in", phoneVariants).limit(1).get();
        }
      }

      if (userCheckSnap.empty) {
        const emptyLidSnap = await db.collection("users").where("whatsappLid", "==", "").limit(5).get();
        if (!emptyLidSnap.empty) {
          const candidates = emptyLidSnap.docs;
          if (candidates.length === 1) {
            userCheckSnap = { empty: false, docs: [candidates[0]] };
          } else {
            const phoneVariants = getPhoneVariants(rawSenderNumber);
            const phoneMatch = candidates.find((d) => {
              const tel = String(d.data().telephone || d.data().phone || "").replace(/\D/g, "");
              return phoneVariants.some((v) => tel.includes(v) || v.includes(tel));
            });
            if (phoneMatch) {
              userCheckSnap = { empty: false, docs: [phoneMatch] };
            }
          }
        }
      }

      if (userCheckSnap.empty) {
        console.log(`[Ignoré] ⚠️ Aucun utilisateur enregistré ne correspond au numéro ou JID : ${rawSenderNumber}`);
        continue;
      }

      const senderData = userCheckSnap.docs[0].data();
      const senderId = userCheckSnap.docs[0].id;
      const userDocRef = userCheckSnap.docs[0].ref;

      if (!senderData.whatsappLid || senderData.whatsappLid !== remoteJid) {
        await userDocRef.update({
          whatsappLid: remoteJid,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }

      console.log(`[Utilisateur Identifié] 👤 Nom : ${senderData.nom || senderData.nomComplet || senderData.nomBoutique} | ID : ${senderId}`);

      const isImage = msg.message?.imageMessage || msg.message?.extendedTextMessage?.contextInfo?.quotedMessage?.imageMessage;
      if (!isImage) {
        console.log(`[Message Texte] 💬 Message reçu sans image. Aucune action de paiement requise.`);
        continue;
      }

      console.log(`[Reçu Détecté] 📷 Une image (reçu Wave) a été reçue. Lancement du traitement...`);

      let base64Image = null;
      try {
        const buffer = await downloadMediaMessage(msg, "buffer", {}, { logger: pino({ level: "silent" }), reuploadRequest: sock.updateMediaMessage });
        base64Image = buffer.toString("base64");
        console.log(`[Téléchargement Image] ✅ Image téléchargée et convertie en base64 (${base64Image.length} caractères)`);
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

        // --- CLIENT : recherche commande active ---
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
            console.log(`[Client] ℹ️ Aucune commande d'achat active pour le client ${senderId}. Reçu ignoré (course de transport simple).`);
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
          console.log(`[Rejet Reçu] ❌ ${reason}`);
          await safeSendMessage(sock, remoteJid, {
            text:
              `⚠️ *Reçu rejeté par sécurité*\n\nMotif : ${reason}.\n\n` +
              `Ouvrez Wave → Historique → partagez le *reçu complet* (statut Complété, capture nette).`,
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

        // ── LIVREUR OU COURSIER : Recharge de solde ──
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
            await sendInAppNotification({
              userId: senderId,
              title: "Pass Gratuit activé",
              body: `${passFreeMatch.hours}h de pass gratuit activées avec succès.`,
              type: "pass_free_activated",
            });
            console.log(`[Pass Gratuit] ✅ +${passFreeMatch.hours}h | ${senderId}`);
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

          await sendInAppNotification({
            userId: senderId,
            title: "Recharge de solde validée",
            body: `${montantRecu.toLocaleString()} F ont été ajoutés à votre solde.`,
            type: "recharge_solde",
          });

          console.log(`[Recharge Livreur] ✅ Solde +${montantRecu} | ${senderId}`);
          continue;
        }

        // ── VENDEUR : Recharge de jetons ──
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
          await sendInAppNotification({
            userId: senderId,
            title: "Recharge jetons validée",
            body: `${montantRecu} jetons crédités.`,
            type: "jetons_recharged",
          });
          console.log(`[Vendeur] ✅ Jetons +${montantRecu} | ${senderId}`);
          continue;
        }

        // ── CLIENT ──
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
          if (!courseId) {
            try {
              const cSnap = await db
                .collection("courses")
                .where("clientId", "==", senderId)
                .where("status", "in", [
                  "arrived_at_pickup",
                  "shopping",
                  "en_courses",
                  "ready_for_pickup",
                  "accepted",
                ])
                .limit(1)
                .get();
              if (!cSnap.empty) {
                courseId = cSnap.docs[0].id;
                const cd = cSnap.docs[0].data();
                assignedCoursierId =
                  assignedCoursierId ||
                  cd.assignedCoursierId ||
                  cd.coursierId ||
                  null;
              }
            } catch (e) {
              console.warn("[commission] lookup course:", e.message);
            }
          }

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
            text:
              `✅ *COMMISSION COURSIER VALIDÉE (500 F)*\n\n` +
              `Le reçu a été vérifié. Passation autorisée — le coursier peut finaliser.`,
          });
          await sendInAppNotification({
            userId: orderData.clientId || senderId,
            title: "Commission validée",
            body: "Commission coursier 500 F validée. Passation autorisée.",
            type: "commission_validated",
            orderId: targetOrderId,
            courseId,
          });
          if (assignedCoursierId) {
            await sendInAppNotification({
              userId: assignedCoursierId,
              title: "Commission client validée",
              body: "Le client a payé la commission. Passation autorisée.",
              type: "commission_validated_coursier",
              orderId: targetOrderId,
              courseId,
            });
          }
          console.log(`[Commission] ✅ order=${targetOrderId}`);
          continue;
        }

        const orderAmount = Number(orderData.amount ?? orderData.prix ?? 0);
        if (orderAmount > 0 && montantRecu !== orderAmount) {
          await safeSendMessage(sock, remoteJid, {
            text:
              `⚠️ *Montant incorrect*\n\n` +
              `Reçu : *${montantRecu.toLocaleString()} F*\n` +
              `Commande : *${orderAmount.toLocaleString()} F*\n\n` +
              `Renvoyez le reçu Wave correspondant au montant exact de la commande.`,
          });
          continue;
        }

        const boutiqueNom = orderData?.nomBoutique || "la boutique";
        const nomArticle = orderData?.items?.[0]?.nom || "produit";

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
          text:
            `✅ *PAIEMENT VALIDÉ (${montantRecu.toLocaleString()} F)*\n\n` +
            `Reçu Wave pour *"${nomArticle}"* — *${boutiqueNom}* vérifié.\n\n` +
            `Commande prise en charge !`,
        });

        await sendInAppNotification({
          userId: orderData.clientId || senderId,
          title: "Paiement de commande validé",
          body: `Paiement de ${montantRecu} F pour "${nomArticle}" validé.`,
          type: "order_payment_validated",
          orderId: targetOrderId,
        });

        console.log(`[Succès] 🎉 Commande ${targetOrderId} validée`);
      } catch (dbErr) {
        if (dbErr instanceof DuplicateTransactionError || dbErr.code === "DUPLICATE_TRANSACTION") {
          console.warn(`[Anti-Fraude] ⚠️ Reçu déjà utilisé`);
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