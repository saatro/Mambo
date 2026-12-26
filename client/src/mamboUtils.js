// ─────────────────────────────────────────────────────────────
//  mamboUtils.js – Architecture de Sécurité & Utilitaires MAMBO
// ─────────────────────────────────────────────────────────────
import { auth, db } from "./firebase";
import {
  signInWithEmailAndPassword,
  setPersistence,
  browserLocalPersistence,
  signOut,
  signInWithCustomToken,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
// Import de votre utilitaire Cloudinary
import { uploadToCloudinary } from "./utils/cloudinary";

// ═══════════════════════════════════════════════
//  CONSTANTES & CONFIGURATION
// ═══════════════════════════════════════════════

export const ADMIN_WAVE = "2250778073456";

export const MAMBO_DOMAINS = {
  client:   "mambo.client",
  coursier: "mambo.coursier",
  livreur:  "mambo.pro",
  vendeur:  "mambo.store",
};

// ═══════════════════════════════════════════════
//  LOGIQUE DU PATTERN LOCK (SCHÉMA)
// ═══════════════════════════════════════════════

// ⚠️ DÉPRÉCIÉ : ce calcul est devinable (aucun secret). Il ne sert plus qu'à créer le compte
// Firebase au moment de l'inscription ; le serveur le remplace aussitôt par un mot de passe
// aléatoire (voir securePattern). La connexion passe par patternLogin().
export const generatePatternPassword = (pattern, phone) => {
  if (!pattern || pattern.length < 3) return null;

  const clean = cleanPhone(phone);
  const patternString = pattern.join("");

  return `MB_${patternString}_${clean.slice(-3)}`;
};

// ═══════════════════════════════════════════════
//  CONNEXION PAR SCHÉMA VÉRIFIÉE PAR LE SERVEUR
// ═══════════════════════════════════════════════

const AUTH_API_BASE = () =>
  (process.env.REACT_APP_BOT_API_URL || process.env.REACT_APP_API_URL || "").replace(/\/+$/, "");

const authError = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });

const callAuthApi = async (path, body, idToken) => {
  let res;
  try {
    res = await fetch(`${AUTH_API_BASE()}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify(body || {}),
    });
  } catch (err) {
    throw authError(
      "auth/network-request-failed",
      "Erreur réseau. Vérifiez votre connexion ou le proxy local.",
      { status: 0, cause: err }
    );
  }

  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;

  const serverMsg = typeof data?.error === "string" && data.error.trim()
    ? data.error.trim()
    : typeof data?.message === "string" && data.message.trim()
      ? data.message.trim()
      : "";

  if (res.status === 401) {
    throw authError("auth/invalid-credential", serverMsg || "Schéma ou numéro incorrect.", { status: 401 });
  }
  if (res.status === 429) {
    const retryAfterSec = data.retryAfterSec || 60;
    const mins = Math.max(1, Math.ceil(retryAfterSec / 60));
    throw authError(
      "auth/too-many-requests",
      serverMsg || `Trop de tentatives. Réessayez dans ${mins} minute${mins > 1 ? "s" : ""}.`,
      { status: 429, retryAfterSec }
    );
  }
  if (res.status === 403) {
    throw authError(
      "mambo/account-disabled",
      serverMsg || "Compte désactivé. Contactez l'assistance.",
      { status: 403 }
    );
  }
  if (res.status === 400) {
    throw authError("mambo/bad-request", serverMsg || "Numéro ou schéma invalide.", { status: 400 });
  }
  if ([502, 503, 504].includes(res.status)) {
    throw authError(
      "mambo/proxy-unavailable",
      serverMsg || `Passerelle indisponible (HTTP ${res.status}). Réessayez dans un instant.`,
      { status: res.status }
    );
  }
  throw authError(
    "mambo/server-error",
    serverMsg || `Erreur serveur (HTTP ${res.status}). Réessayez dans un instant.`,
    { status: res.status }
  );
};

/**
 * Vérifie que la réponse du serveur contient bien un JWT Firebase valide (3 segments eyJ...)
 * avant de le passer à signInWithCustomToken.
 */
const extractCustomToken = (data, endpoint) => {
  const raw = typeof data?.token === "string" ? data.token : data?.customToken;
  const token = typeof raw === "string" ? raw.trim() : "";
  const isJwt = token.split(".").length === 3 && token.startsWith("eyJ");

  if (!isJwt) {
    console.error(`[MAMBO auth] ${endpoint} : jeton invalide`, {
      keys: data && typeof data === "object" ? Object.keys(data) : [],
      tokenType: typeof data?.token,
      customTokenType: typeof data?.customToken,
    });
    throw authError("mambo/unavailable", "Jeton d'authentification invalide.", { status: 500 });
  }

  return token;
};

/**
 * Connexion par numéro + schéma. Le serveur vérifie le schéma (limite de tentatives,
 * blocage progressif) puis renvoie un jeton Firebase.
 * @returns {Promise<import("firebase/auth").UserCredential>}
 */
export const patternLogin = async (phone, pattern) => {
  const data = await callAuthApi("/api/auth/pattern-login", { phone: cleanPhone(phone), pattern });
  const token = extractCustomToken(data, "/api/auth/pattern-login");
  await setPersistence(auth, browserLocalPersistence);
  return signInWithCustomToken(auth, token);
};

/**
 * À appeler UNE FOIS l'inscription terminée (utilisateur connecté) : le serveur enregistre
 * le schéma (hash) et remplace le mot de passe Firebase par un mot de passe aléatoire.
 * purpose : "register" (nouveau compte, 5 points min) ou "sync" (compte existant).
 */
export const securePattern = async (pattern, purpose = "register") => {
  const user = auth.currentUser;
  if (!user) throw authError("auth/no-current-user", "Session expirée. Reconnectez-vous.");
  const idToken = await user.getIdToken();
  const data = await callAuthApi("/api/auth/pattern-secure", { pattern, purpose }, idToken);
  const token = extractCustomToken(data, "/api/auth/pattern-secure");
  // Le changement de mot de passe invalide l'ancienne session : on ouvre une session neuve.
  await signInWithCustomToken(auth, token);
  return true;
};

// ═══════════════════════════════════════════════
//  TÉLÉPHONE & EMAIL TECHNIQUE
// ═══════════════════════════════════════════════

export const cleanPhone = (phone = "") => {
  let cleaned = phone.replace(/\D/g, "");
  if (cleaned.startsWith("225")) cleaned = cleaned.substring(3);
  return cleaned.slice(-10);
};

export const buildEmail = (email = "", phone = "", role = "client") => {
  const trimmed = email?.trim().toLowerCase();
  if (trimmed && trimmed.includes("@") && !trimmed.endsWith(".mambo.client")) {
    return trimmed;
  }
  return `${cleanPhone(phone)}@${MAMBO_DOMAINS[role] || MAMBO_DOMAINS.client}`;
};

export const phoneToEmail = (phone, role = "client") => buildEmail("", phone, role);

// ═══════════════════════════════════════════════
//  AUTHENTIFICATION & SÉCURITÉ
// ═══════════════════════════════════════════════

export const authErrorMessage = (code = "") => {
  const map = {
    "auth/email-already-in-use":   "Ce numéro est déjà enregistré.",
    "auth/invalid-email":          "Format d'identifiant invalide.",
    "auth/weak-password":          "Schéma trop simple. Reliez plus de points.",
    "auth/wrong-password":         "Schéma ou numéro incorrect.",
    "auth/user-not-found":         "Aucun compte trouvé pour ce numéro.",
    "auth/too-many-requests":      "Trop de tentatives. Réessayez plus tard.",
    "auth/network-request-failed": "Erreur réseau. Vérifiez votre connexion.",
    "auth/invalid-credential":     "Schéma ou numéro incorrect.",
    "mambo/account-disabled":      "Compte désactivé. Contactez l'assistance.",
    "mambo/unavailable":           "Service momentanément indisponible. Réessayez.",
    "mambo/proxy-unavailable":     "Passerelle indisponible. Réessayez dans un instant.",
    "mambo/server-error":          "Erreur serveur. Réessayez dans un instant.",
    "mambo/bad-request":           "Numéro ou schéma invalide.",
  };
  return map[code] || "Erreur de connexion. Vérifiez vos informations.";
};

export const mamboSignIn = async (email, password, expectedRole) => {
  await setPersistence(auth, browserLocalPersistence);

  const userCredential = await signInWithEmailAndPassword(auth, email, password);
  const user = userCredential.user;

  const snap = await getDoc(doc(db, "users", user.uid));

  if (!snap.exists()) {
    await signOut(auth);
    throw Object.assign(new Error("Compte introuvable."), { code: "mambo/not-found" });
  }

  const data = snap.data();
  const role = data.role?.toLowerCase();

  if (role !== "admin" && role !== expectedRole) {
    await signOut(auth);
    throw Object.assign(
      new Error(`Accès refusé : Ce compte n'est pas un compte ${expectedRole}.`),
      { code: "mambo/wrong-role" }
    );
  }

  return { user, data };
};

// ═══════════════════════════════════════════════
//  GESTION DES FICHIERS (CLOUD-BASED)
// ═══════════════════════════════════════════════

/**
 * Upload un fichier vers Cloudinary
 * @param {File} file
 * @returns {Promise<string>} URL de l'image
 */
export const uploadFile = async (file) => {
  if (!file) return "";
  try {
    // Utilisation de votre utilitaire Cloudinary centralisé
    const secureUrl = await uploadToCloudinary(file);
    return secureUrl;
  } catch (error) {
    console.error("Upload Error:", error);
    throw new Error("Impossible d'envoyer l'image.");
  }
};

export const validateFileSize = (file, maxMb = 5) => {
  if (file && file.size > maxMb * 1024 * 1024)
    return `Fichier trop lourd (max ${maxMb} Mo)`;
  return null;
};

// ═══════════════════════════════════════════════
//  COMMUNICATION & VALIDATION
// ═══════════════════════════════════════════════

export const openWhatsApp = (message) => {
  const url = `https://wa.me/${ADMIN_WAVE}?text=${encodeURIComponent(message)}`;
  window.open(url, "_blank");
};

export const isPlaqueValide = (plaque = "") => {
  const ancien  = /^[0-9]{4}[A-Z]{2}[0-9]{2}$/;
  const nouveau = /^[A-Z]{2}[0-9]{3}[A-Z]{2}$/;
  return ancien.test(plaque.toUpperCase()) || nouveau.test(plaque.toUpperCase());
};