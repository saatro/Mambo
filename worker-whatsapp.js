import makeWASocket, {
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestWaWebVersion,
  initAuthCreds,
  BufferJSON,
} from "@whiskeysockets/baileys";
import crypto from "crypto";
import dotenv from "dotenv";
import admin from "firebase-admin";
import fs from "fs";
import path from "path";
import pino from "pino";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

const LEGACY_MERCHANT_NAME = process.env.LEGACY_MERCHANT_NAME || "LEGACY";
const WA_BOT_NUMBER = String(process.env.WA_BOT_NUMBER || "2250778073456").replace(/\D/g, "");
const VERIFY_REF_TTL_MS = 10 * 60 * 1000;
const VERIFY_CODE_TTL_MS = 10 * 60 * 1000;
const VERIFY_RESEND_MIN_MS = 30 * 1000;
const VERIFY_REF_REGEX = /MAMBO[\s_-]*((?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{8})/i;
const VERIFY_SECRET = process.env.VERIFY_SECRET || "mambo-verify-secret";
const REQUIRE_VERIFIED_FOR_LIVREUR_RELAY = process.env.WA_RELAY_REQUIRES_VERIFIED === "true";

const serviceAccountPath = path.resolve(process.cwd(), "serviceAccountKey.json");
if (!admin.apps.length) {
  if (fs.existsSync(serviceAccountPath)) {
    const serviceAccount = JSON.parse(fs.readFileSync(serviceAccountPath, "utf8"));
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
    console.log("[Worker] Firebase Admin initialise via serviceAccountKey.json local.");
  } else {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    let rawPrivateKey = process.env.FIREBASE_PRIVATE_KEY;
    if (rawPrivateKey) rawPrivateKey = rawPrivateKey.replace(/\\n/g, "\n");
    if (!projectId || !clientEmail || !rawPrivateKey) {
      console.error("[Worker] Identifiants Firebase introuvables.");
      process.exit(1);
    }
    admin.initializeApp({
      credential: admin.credential.cert({ projectId, clientEmail, privateKey: rawPrivateKey }),
    });
    console.log("[Worker] Firebase Admin initialise via variables d'environnement.");
  }
}

const db = admin.firestore();

function sanitizePhoneNumber(rawInput) {
  if (!rawInput) return "";
  let digits = String(rawInput).replace(/[^0-9]/g, "");
  if (digits.startsWith("225") && digits.length >= 12) digits = digits.slice(3);
  return digits;
}

function toLocalCiPhone(raw) {
  let d = sanitizePhoneNumber(raw);
  if (!d) return "";
  if (d.length === 10 && d.startsWith("0")) return d;
  if (d.length === 9) return "0" + d;
  if (d.length >= 8 && d.length <= 10) return d.startsWith("0") ? d : "0" + d;
  return d;
}

function getPhoneVariants(from) {
  if (!from) return [];
  const digits = String(from).replace(/[^0-9]/g, "");
  if (!digits) return [];
  if (digits.length === 6) return [digits];
  let local10 = digits.startsWith("225") && digits.length >= 12
    ? digits.slice(3)
    : digits.length === 9
      ? "0" + digits
      : digits;
  const baseWithoutZero = local10.startsWith("0") ? local10.slice(1) : local10;
  const withZero = local10.startsWith("0") ? local10 : "0" + local10;
  return Array.from(new Set([withZero, baseWithoutZero, `225${baseWithoutZero}`, `225${withZero}`, digits])).slice(0, 10);
}

function generateVerifyCode() {
  return String(crypto.randomInt(100000, 1000000));
}

function hashVerifyCode(uid, code) {
  return crypto.createHmac("sha256", VERIFY_SECRET).update(`${uid}:${code}`).digest("hex");
}

function extractMessageText(msg) {
  let m = msg?.message || {};
  m = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.documentWithCaptionMessage?.message || m;
  return m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || "";
}

function extractVerifyRef(text) {
  const m = String(text || "").match(VERIFY_REF_REGEX);
  return m ? m[1].toUpperCase() : null;
}

function jidToDigits(jid) {
  if (typeof jid !== "string" || !jid.endsWith("@s.whatsapp.net")) return "";
  return jid.split("@")[0].split(":")[0].replace(/\D/g, "");
}

function isLivreurRoleName(role) {
  const r = String(role || "").toLowerCase();
  return r.includes("livreur") || r === "driver";
}

function maskPhone(local) {
  const d = String(local || "");
  if (d.length < 6) return "****";
  return d.slice(0, 2) + "*".repeat(d.length - 4) + d.slice(-2);
}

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
      } catch (_) {}
    }
  }
  return "";
}

async function safeSendMessage(sock, jid, content) {
  return sock.sendMessage(jid, content);
}

async function sendInAppNotification({ userId, title, body, type, courseId, orderId, extra = {} }) {
  if (!userId) return;
  await db.collection("inAppMessages").add({
    receiverId: userId,
    title: title || "Mambo Information",
    body: body || "",
    text: body || "",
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
}

async function sendWhatsAppToVendor(sock, vendorId, messageText) {
  if (!vendorId) return;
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
  if (targetJid) await safeSendMessage(sock, targetJid, { text: messageText });
}

async function handlePhoneVerificationMessage(sock, msg) {
  const remoteJid = msg.key.remoteJid;
  const ref = extractVerifyRef(extractMessageText(msg));
  if (!ref) return false;
  const reply = (text) => safeSendMessage(sock, remoteJid, { text });

  const snap = await db.collection("wa_verifications").where("ref", "==", ref).limit(1).get();
  if (snap.empty) {
    await reply("Code de verification inconnu ou expire. Rouvrez l'application Mambo.");
    return true;
  }
  const vDoc = snap.docs[0];
  const v = vDoc.data();
  const uid = vDoc.id;
  const now = Date.now();
  if (v.status === "verified") {
    await reply("Votre numero est deja verifie.");
    return true;
  }
  if (now > (v.refExpiresAtMs || 0)) {
    await reply("Ce code de verification a expire.");
    return true;
  }
  if (v.codeSentAtMs && now - v.codeSentAtMs < VERIFY_RESEND_MIN_MS) return true;

  const userSnap = await db.collection("users").doc(uid).get();
  if (!userSnap.exists) return true;
  const declaredLocal = toLocalCiPhone(userSnap.data().telephone || userSnap.data().phone || userSnap.data().telephoneE164);
  const senderDigits = await resolveSenderPhone(sock, msg);
  if (!senderDigits) return true;
  const senderLocal = toLocalCiPhone(senderDigits);
  if (!declaredLocal || senderLocal !== declaredLocal) {
    await reply(`Ce numero WhatsApp ne correspond pas au compte (${maskPhone(declaredLocal)}).`);
    return true;
  }
  const idSnap = await db.collection("wa_identities").doc(senderLocal).get();
  if (idSnap.exists && idSnap.data().uid !== uid) return true;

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
  await reply(`Mambo - votre code de verification : *${code}* (valable 10 minutes).`);
  return true;
}

async function useFirestoreAuthState(collectionName = "mambo_whatsapp_session") {
  const writeData = async (data, id) => {
    await db.collection(collectionName).doc(id).set({ data: JSON.stringify(data, BufferJSON.replacer) });
  };
  const readData = async (id) => {
    try {
      const docSnap = await db.collection(collectionName).doc(id).get();
      if (!docSnap.exists) return null;
      return JSON.parse(docSnap.data().data, BufferJSON.reviver);
    } catch (_) {
      return null;
    }
  };
  const removeData = async (id) => {
    try { await db.collection(collectionName).doc(id).delete(); } catch (_) {}
  };
  const creds = (await readData("creds")) || initAuthCreds();
  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          for (const id of ids) {
            const value = await readData(`${type}-${id}`);
            if (value) data[id] = value;
          }
          return data;
        },
        set: async (data) => {
          const tasks = [];
          for (const category of Object.keys(data)) {
            for (const id of Object.keys(data[category])) {
              const value = data[category][id];
              const key = `${category}-${id}`;
              tasks.push(value ? writeData(value, key) : removeData(key));
            }
          }
          await Promise.all(tasks);
        },
      },
    },
    saveCreds: async () => writeData(creds, "creds"),
  };
}

const PASS_FREE_PRICES = { abidjan: { h12: 2000, h24: 5000 }, externe: { h12: 500, h24: 1000 } };
function isLivreurExterne(userData) {
  const role = String(userData?.role || "").toLowerCase();
  const zone = String(userData?.zone || userData?.sectorZone || "abidjan").toLowerCase();
  return role.includes("externe") || role.includes("livreur-") || (zone && zone !== "abidjan");
}
function matchPassFreeAmount(amount, userData) {
  const n = Number(amount) || 0;
  const prices = isLivreurExterne(userData) ? PASS_FREE_PRICES.externe : PASS_FREE_PRICES.abidjan;
  if (n === prices.h12) return { hours: 12, amount: n };
  if (n === prices.h24) return { hours: 24, amount: n };
  return null;
}

class DuplicateTransactionError extends Error {
  constructor() { super("DUPLICATE_TRANSACTION"); this.code = "DUPLICATE_TRANSACTION"; }
}

async function callGeminiReceiptVerification({ base64Image, merchantAttendu, montantAttendu }) {
  if (!base64Image || base64Image.length < 1000) throw new Error("Image invalide ou illisible.");
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) throw new Error("Configuration IA manquante.");
  const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: `Analyse ce recu Wave CI. Marchand: ${merchantAttendu || LEGACY_MERCHANT_NAME}. Montant: ${montantAttendu ?? "libre"}. JSON strict: {"isValid":boolean,"transactionId":string|null,"detectedAmount":number|null,"checklist":{"isWaveReceipt":boolean,"isStatusCompleted":boolean},"rejectionReason":string|null}` },
            { inline_data: { mime_type: "image/jpeg", data: base64Image } },
          ],
        }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 1024, responseMimeType: "application/json" },
      }),
    }
  );
  if (!response.ok) throw new Error(`Erreur API Gemini (${response.status}).`);
  const json = await response.json();
  const rawText = json?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
  const parsed = JSON.parse(rawText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim());
  const detectedAmount = parsed?.detectedAmount != null ? Number(parsed.detectedAmount) : null;
  let transactionId = (parsed?.transactionId && String(parsed.transactionId).trim()) || null;
  if (!transactionId || transactionId.length < 4) {
    transactionId = `WAVE_${crypto.createHash("sha256").update(base64Image.slice(0, 8000) + String(detectedAmount || 0)).digest("hex").slice(0, 20).toUpperCase()}`;
  }
  const amountMatches = !(montantAttendu && !Number.isNaN(Number(montantAttendu)) && Number(montantAttendu) > 0 && detectedAmount != null) || Number(detectedAmount) === Number(montantAttendu);
  const isValid = Boolean(parsed?.isValid) && Boolean(parsed?.checklist?.isWaveReceipt) && Boolean(parsed?.checklist?.isStatusCompleted) && detectedAmount > 0 && amountMatches && Boolean(transactionId);
  return { isValid, transactionId, detectedAmount: detectedAmount || 0, checklist: parsed?.checklist || {}, rejectionReason: parsed?.rejectionReason || null };
}

async function creditUserBalanceAtomique({ userId, amount, transactionId, userName, creditField = "solde", type = "recharge_solde" }) {
  const payRef = db.collection("paiements_verifies").doc(transactionId);
  const userRef = db.collection("users").doc(userId);
  await db.runTransaction(async (tx) => {
    if ((await tx.get(payRef)).exists) throw new DuplicateTransactionError();
    tx.set(payRef, { userId, userName, merchantName: LEGACY_MERCHANT_NAME, montant: amount, transactionId, type, creditField, source: "whatsapp_worker", createdAt: admin.firestore.FieldValue.serverTimestamp() });
    tx.update(userRef, { [creditField]: admin.firestore.FieldValue.increment(amount), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  });
}

async function activatePassFreeAtomique({ userId, hours, amount, transactionId, userName }) {
  const payRef = db.collection("paiements_verifies").doc(transactionId);
  const userRef = db.collection("users").doc(userId);
  const ms = hours * 60 * 60 * 1000;
  await db.runTransaction(async (tx) => {
    if ((await tx.get(payRef)).exists) throw new DuplicateTransactionError();
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists) throw new Error("USER_NOT_FOUND");
    let base = Date.now();
    const until = userSnap.data().passFreeUntil?.toDate?.().getTime();
    if (until && until > base) base = until;
    tx.set(payRef, { userId, userName, merchantName: LEGACY_MERCHANT_NAME, montant: amount, transactionId, type: "pass_free", passHours: hours, source: "whatsapp_worker", createdAt: admin.firestore.FieldValue.serverTimestamp() });
    tx.update(userRef, { passFreeUntil: admin.firestore.Timestamp.fromDate(new Date(base + ms)), passFreeLastAmount: amount, passFreeLastHours: hours, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  });
}

async function processClientOrderPaymentAtomique({ clientId, clientName, amount, transactionId, orderId, merchantNameUsed, orderDetails, sock }) {
  const payRef = db.collection("paiements_verifies").doc(transactionId);
  const clientRef = db.collection("users").doc(clientId);
  const boutiqueNom = orderDetails?.nomBoutique || "la boutique";
  const itemName = orderDetails?.items?.[0]?.nom || "produit";
  await db.runTransaction(async (tx) => {
    if ((await tx.get(payRef)).exists) throw new DuplicateTransactionError();
    tx.set(payRef, { clientId, clientName, merchantName: merchantNameUsed || LEGACY_MERCHANT_NAME, montant: amount, transactionId, type: "paiement_commande_dynamique", orderId: orderId || null, source: "whatsapp_worker", createdAt: admin.firestore.FieldValue.serverTimestamp() });
    tx.set(clientRef, { dernierPaiementArticles: transactionId, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    if (orderId) {
      tx.update(db.collection("orders").doc(orderId), {
        status: "paye_ia_valide", paymentStatus: "payment_validated", paymentValidatedAt: admin.firestore.FieldValue.serverTimestamp(),
        paymentTransactionId: transactionId, updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
  });
  if (clientId && orderId) {
    await sendInAppNotification({ userId: clientId, title: "Commande enregistree", body: `Votre commande #${orderDetails?.orderId || orderId} est payee.`, type: "order_created", orderId });
  }
  const vendeurId = orderDetails?.vendeurId || orderDetails?.vendorId;
  if (vendeurId) {
    await sendInAppNotification({ userId: vendeurId, title: `Paiement recu - ${boutiqueNom}`, body: `Le client ${clientName} a regle ${amount} F pour "${itemName}".`, type: "vendeur_order_paid", orderId: orderId || null });
    await sendWhatsAppToVendor(sock, vendeurId, `Paiement recu - ${boutiqueNom}\n${clientName} a regle ${amount} F pour "${itemName}".`);
  }
}

async function processClientCommissionAtomique({ clientId, clientName, amount, transactionId, orderId, courseId, assignedCoursierId, merchantNameUsed }) {
  const payRef = db.collection("paiements_verifies").doc(transactionId);
  await db.runTransaction(async (tx) => {
    if ((await tx.get(payRef)).exists) throw new DuplicateTransactionError();
    tx.set(payRef, { clientId, clientName, merchantName: merchantNameUsed || LEGACY_MERCHANT_NAME, montant: amount, transactionId, type: "paiement_commission_coursier", orderId: orderId || null, courseId: courseId || null, assignedCoursierId: assignedCoursierId || null, source: "whatsapp_worker", createdAt: admin.firestore.FieldValue.serverTimestamp() });
    if (orderId) tx.update(db.collection("orders").doc(orderId), { commissionPaid: true, commissionPaidAt: admin.firestore.FieldValue.serverTimestamp(), commissionTransactionId: transactionId, status: "ready_for_pickup", updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    if (courseId) tx.update(db.collection("courses").doc(courseId), { commissionPaid: true, commissionTransactionId: transactionId, paymentStatus: "payment_validated", status: "ready_for_pickup", updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    if (assignedCoursierId) tx.update(db.collection("users").doc(assignedCoursierId), { solde: admin.firestore.FieldValue.increment(amount), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  });
}

let relayUnsub = null;
let courseUnsub = null;
const courseStatusCache = new Map();

function startInAppToWhatsAppRelay(sock) {
  if (relayUnsub) return;
  relayUnsub = db.collection("inAppMessages").where("whatsappRelayed", "==", false).onSnapshot((snap) => {
    snap.docChanges().forEach(async (change) => {
      if (change.type !== "added") return;
      const docId = change.doc.id;
      const { receiverId, title, body, text, vendeurPhone, type } = change.doc.data();
      if (!receiverId) return;
      try {
        let targetJid = "";
        const userSnap = await db.collection("users").doc(receiverId).get();
        if (userSnap.exists) {
          const u = userSnap.data();
          if (REQUIRE_VERIFIED_FOR_LIVREUR_RELAY && isLivreurRoleName(u.role) && u.phoneVerified !== true) {
            await db.collection("inAppMessages").doc(docId).update({ whatsappRelayed: true, whatsappRelayError: "Numero non verifie", whatsappRelayedAt: admin.firestore.FieldValue.serverTimestamp() });
            return;
          }
          if (u.whatsappLid) targetJid = u.whatsappLid.includes("@") ? u.whatsappLid : `${u.whatsappLid}@lid`;
          else if (u.telephone || u.phone) {
            const phone = toLocalCiPhone(u.telephone || u.phone);
            if (phone) targetJid = `225${phone}@s.whatsapp.net`;
          }
        }
        if (!targetJid && type === "vendeur_order_paid" && vendeurPhone) {
          const phone = toLocalCiPhone(vendeurPhone);
          if (phone) targetJid = `225${phone}@s.whatsapp.net`;
        }
        if (targetJid) {
          await safeSendMessage(sock, targetJid, { text: `*${title || "Mambo"}*\n\n${body || text || ""}` });
          await db.collection("inAppMessages").doc(docId).update({ whatsappRelayed: true, whatsappRelayedAt: admin.firestore.FieldValue.serverTimestamp() });
        } else {
          await db.collection("inAppMessages").doc(docId).update({ whatsappRelayed: true, whatsappRelayError: "Numero introuvable", whatsappRelayedAt: admin.firestore.FieldValue.serverTimestamp() });
        }
      } catch (err) {
        await db.collection("inAppMessages").doc(docId).update({ whatsappRelayed: true, whatsappRelayError: err.message, whatsappRelayedAt: admin.firestore.FieldValue.serverTimestamp() }).catch(() => {});
      }
    });
  });
}

function listenToCourseStatusChanges() {
  if (courseUnsub) return;
  courseUnsub = db.collection("courses").onSnapshot((snapshot) => {
    snapshot.docChanges().forEach(async (change) => {
      if (change.type !== "modified" && change.type !== "added") return;
      const courseId = change.doc.id;
      const course = change.doc.data();
      const prev = courseStatusCache.get(courseId);
      courseStatusCache.set(courseId, course.status);
      if (change.type === "added" && !prev) return;
      if (prev === course.status) return;
      const clientId = course.clientId || course.clientUserId || course.userId;
      if (!clientId) return;
      const map = {
        accepted: ["Livreur trouve !", "Votre livreur a accepte la course."],
        in_transit: ["Colis en route", "Votre livreur est en route vers la destination."],
        arrived_at_client: ["Livreur arrive", "Votre livreur est arrive a destination."],
        completed: ["Livraison terminee", "Votre commande a ete livree avec succes."],
      };
      const entry = map[course.status];
      if (entry) {
        await sendInAppNotification({ userId: clientId, title: entry[0], body: entry[1], type: `course_${course.status}`, courseId, orderId: course.orderId || course.linkedOrderId || null });
      }
    });
  });
}

let isConnecting = false;
let isShuttingDown = false;
let reconnectTimer = null;
let reconnectAttempts = 0;
let currentSock = null;

function scheduleReconnect(reason) {
  if (isShuttingDown || reconnectTimer) return;
  const delayMs = Math.min(60000, 3000 * Math.pow(2, reconnectAttempts));
  reconnectAttempts += 1;
  console.warn(`[Worker] Reconnexion (${reason}) dans ${Math.round(delayMs / 1000)}s...`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectToWhatsApp();
  }, delayMs);
}

async function connectToWhatsApp() {
  if (isConnecting || isShuttingDown) return;
  isConnecting = true;
  try {
    const { state, saveCreds } = await useFirestoreAuthState("mambo_whatsapp_session");
    let version;
    try { version = (await fetchLatestWaWebVersion()).version; } catch (_) {}
    const sock = makeWASocket({ version, auth: state, logger: pino({ level: "silent" }), printQRInTerminal: false });
    currentSock = sock;
    let readyLoggedForSocket = false;
    let pairingRequested = false;

    sock.ev.on("creds.update", saveCreds);
    sock.ev.on("connection.update", async (update) => {
      const { connection, lastDisconnect } = update;
      if (!sock.authState.creds.registered && (connection === "open" || connection === "connecting") && !pairingRequested) {
        pairingRequested = true;
        setTimeout(async () => {
          try {
            const code = await sock.requestPairingCode(WA_BOT_NUMBER);
            console.log(`\nCODE D'APPAIRAGE WHATSAPP BUSINESS : ${code}\n`);
          } catch (err) {
            console.error("Erreur generation code d'appairage :", err.message);
          }
        }, 3000);
      }
      if (connection === "open") {
        reconnectAttempts = 0;
        if (!readyLoggedForSocket) {
          readyLoggedForSocket = true;
          console.log("WhatsApp Business connecte et operationnel !");
        }
        startInAppToWhatsAppRelay(sock);
        listenToCourseStatusChanges();
      } else if (connection === "close") {
        readyLoggedForSocket = false;
        isConnecting = false;
        const code = lastDisconnect?.error?.output?.statusCode;
        if (code === DisconnectReason.loggedOut) {
          try {
            const snap = await db.collection("mambo_whatsapp_session").get();
            const batch = db.batch();
            snap.docs.forEach((d) => batch.delete(d.ref));
            await batch.commit();
          } catch (_) {}
          scheduleReconnect("loggedOut");
        } else {
          scheduleReconnect(`code_${code || "unknown"}`);
        }
      }
    });

    sock.ev.on("messages.upsert", async ({ messages, type }) => {
      if (type !== "notify") return;
      for (const msg of messages) {
        if (msg.key.fromMe) continue;
        const remoteJid = msg.key.remoteJid;
        if (!remoteJid || remoteJid.endsWith("@g.us") || remoteJid.includes("status@broadcast")) continue;
        try { if (await handlePhoneVerificationMessage(sock, msg)) continue; } catch (_) { continue; }
        const currentLid = remoteJid.endsWith("@lid") ? remoteJid : null;
        const rawSenderNumber = remoteJid.replace(/@.*$/, "").replace(/\D/g, "");
        let realPhoneNumber = msg.key.participant?.endsWith("@s.whatsapp.net")
          ? msg.key.participant.replace(/@.*$/, "").replace(/\D/g, "")
          : remoteJid.endsWith("@s.whatsapp.net")
            ? remoteJid.replace(/@.*$/, "").replace(/\D/g, "")
            : msg.key.remoteJidAlt?.endsWith("@s.whatsapp.net")
              ? msg.key.remoteJidAlt.replace(/@.*$/, "").replace(/\D/g, "")
              : "";
        if (!realPhoneNumber) realPhoneNumber = await resolveSenderPhone(sock, msg);
        let userCheckSnap = await db.collection("users").where("whatsappLid", "==", remoteJid).limit(1).get();
        if (userCheckSnap.empty && rawSenderNumber) userCheckSnap = await db.collection("users").where("whatsappLid", "==", rawSenderNumber).limit(1).get();
        if (userCheckSnap.empty && realPhoneNumber) {
          for (const variant of getPhoneVariants(realPhoneNumber)) {
            for (const field of ["telephone", "phone", "telephoneE164"]) {
              const q = await db.collection("users").where(field, "==", variant).limit(1).get();
              if (!q.empty) { userCheckSnap = q; break; }
            }
            if (!userCheckSnap.empty) break;
          }
        }
        if (userCheckSnap.empty) continue;
        const senderData = userCheckSnap.docs[0].data();
        const senderId = userCheckSnap.docs[0].id;
        if (currentLid && senderData.whatsappLid !== currentLid) {
          await userCheckSnap.docs[0].ref.update({ whatsappLid: currentLid, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
        }
        const isImage = msg.message?.imageMessage || msg.message?.extendedTextMessage?.contextInfo?.quotedMessage?.imageMessage;
        if (!isImage) continue;
        let base64Image = null;
        try {
          const buf = await downloadMediaMessage(msg, "buffer", {}, { logger: pino({ level: "silent" }), reuploadRequest: sock.updateMediaMessage });
          base64Image = buf.toString("base64");
        } catch (_) {
          await safeSendMessage(sock, remoteJid, { text: "Impossible de lire la capture du recu." });
          continue;
        }
        try {
          const userRole = String(senderData.role || "client").toLowerCase();
          const isLivreurOrCoursier = userRole.includes("livreur") || userRole === "driver" || userRole === "coursier" || userRole.includes("rayonniste");
          const isVendeur = userRole.includes("vendeur") || userRole.includes("boutique") || userRole === "merchant" || Boolean(senderData.nomBoutique || senderData.enseigne);
          let merchantAttendu = LEGACY_MERCHANT_NAME;
          let targetOrderId = null;
          let orderData = null;
          let courseId = null;
          let assignedCoursierId = null;
          if (!isLivreurOrCoursier && !isVendeur) {
            const statuses = ["en_attente_paiement", "pending", "attente_livreur", "en_attente_commission", "en_preparation", "arrived_at_client", "paye_ia_valide", "en_attente_coursier"];
            let orderSnap = await db.collection("orders").where("clientId", "==", senderId).where("status", "in", statuses).limit(1).get();
            if (orderSnap.empty) orderSnap = await db.collection("orders").where("userId", "==", senderId).where("status", "in", statuses).limit(1).get();
            if (orderSnap.empty) continue;
            orderData = orderSnap.docs[0].data();
            targetOrderId = orderSnap.docs[0].id;
            merchantAttendu = orderData.waveVendeur || orderData.vendeurPhone || orderData.vendorPhone || LEGACY_MERCHANT_NAME;
            assignedCoursierId = orderData.coursierId || orderData.assignedCoursierId || null;
            courseId = orderData.courseId || orderData.linkedCourseId || null;
          }
          const dataIA = await callGeminiReceiptVerification({ base64Image, merchantAttendu, montantAttendu: null });
          if (!dataIA.isValid) {
            await safeSendMessage(sock, remoteJid, { text: `Recu rejete : ${dataIA.rejectionReason || "recu invalide"}.` });
            continue;
          }
          const montantRecu = Number(dataIA.detectedAmount || 0);
          const displayName = senderData.prenom || senderData.nom || senderData.nomComplet || senderData.nomBoutique || "Utilisateur";
          if (isLivreurOrCoursier) {
            const passFreeMatch = matchPassFreeAmount(montantRecu, senderData);
            if (passFreeMatch) {
              await activatePassFreeAtomique({ userId: senderId, hours: passFreeMatch.hours, amount: passFreeMatch.amount, transactionId: dataIA.transactionId, userName: displayName });
              await safeSendMessage(sock, remoteJid, { text: `Pass Gratuit Active (${passFreeMatch.hours}h).` });
              continue;
            }
            await creditUserBalanceAtomique({ userId: senderId, amount: montantRecu, transactionId: dataIA.transactionId, userName: displayName, creditField: "solde", type: "recharge_solde" });
            await safeSendMessage(sock, remoteJid, { text: `Recharge validee : +${montantRecu.toLocaleString()} F.` });
            continue;
          }
          if (isVendeur && !orderData) {
            await creditUserBalanceAtomique({ userId: senderId, amount: montantRecu, transactionId: dataIA.transactionId, userName: displayName, creditField: "jetons", type: "recharge_jetons" });
            await safeSendMessage(sock, remoteJid, { text: `Jetons credites : +${montantRecu.toLocaleString()}.` });
            continue;
          }
          if (!orderData) {
            await safeSendMessage(sock, remoteJid, { text: "Aucune commande en attente trouvee." });
            continue;
          }
          const isSuper = String(orderData.type || "").toLowerCase() === "supermarche" || orderData.status === "en_attente_commission";
          if (montantRecu === 500 && isSuper) {
            await processClientCommissionAtomique({ clientId: orderData.clientId || senderId, clientName: orderData.clientName || displayName, amount: montantRecu, transactionId: dataIA.transactionId, orderId: targetOrderId, courseId, assignedCoursierId, merchantNameUsed: merchantAttendu });
            await safeSendMessage(sock, remoteJid, { text: "Commission coursier validee (500 F)." });
            continue;
          }
          const orderAmount = Number(orderData.amount ?? orderData.prix ?? 0);
          if (orderAmount > 0 && montantRecu !== orderAmount) {
            await safeSendMessage(sock, remoteJid, { text: `Montant incorrect : recu ${montantRecu.toLocaleString()} F / commande ${orderAmount.toLocaleString()} F.` });
            continue;
          }
          await processClientOrderPaymentAtomique({ clientId: orderData.clientId || senderId, clientName: orderData.clientName || displayName, amount: montantRecu, transactionId: dataIA.transactionId, orderId: targetOrderId, merchantNameUsed: merchantAttendu, orderDetails: orderData, sock });
          await safeSendMessage(sock, remoteJid, { text: `Paiement valide (${montantRecu.toLocaleString()} F).` });
        } catch (dbErr) {
          if (dbErr instanceof DuplicateTransactionError || dbErr.code === "DUPLICATE_TRANSACTION") {
            await safeSendMessage(sock, remoteJid, { text: "Ce recu Wave a deja ete utilise." });
          } else {
            console.error("[Worker] Erreur traitement recu :", dbErr.message);
            await safeSendMessage(sock, remoteJid, { text: "Erreur technique lors de la validation du recu." });
          }
        }
      }
    });
  } catch (err) {
    isConnecting = false;
    console.error("[Worker] Echec connexion WhatsApp :", err.message);
    scheduleReconnect("init_error");
  }
}

function shutdown(signal) {
  isShuttingDown = true;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  if (relayUnsub) relayUnsub();
  if (courseUnsub) courseUnsub();
  try { currentSock?.end?.(new Error(signal)); } catch (_) {}
  console.log(`[Worker] Arret propre (${signal}).`);
  process.exit(0);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

connectToWhatsApp();
