import React, { useState, useEffect } from "react";
import { auth, db } from "../firebase";
import { createUserWithEmailAndPassword, updateProfile } from "firebase/auth";
import {
  doc,
  setDoc,
  serverTimestamp,
  collection,
  query,
  where,
  getDocs,
} from "firebase/firestore";
import { useNavigate, useLocation } from "react-router-dom";
import { toast, ToastContainer } from "react-toastify";
import MamboLock from "../components/MamboLock";
import {
  Phone,
  Loader2,
  Lock,
  ArrowLeft,
  CreditCard,
  CheckCircle,
} from "lucide-react";
import {
  cleanPhone,
  authErrorMessage,
  generatePatternPassword,
} from "../mamboUtils";
import "react-toastify/dist/ReactToastify.css";
import "./PageInscriptionClient.css";

const CLOUDINARY_PRESET = "mambo_upload";
const CLOUDINARY_CLOUD = "dh157ll3x";

// URL du backend Render sécurisé
const BACKEND_API_URL = "https://pwa-backend-psyy.onrender.com";

// Clé et endpoint Groq de secours pour le texte / OCR de secours
const GROQ_API_KEY = process.env.REACT_APP_GROQ_API_KEY || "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";

/** Normalise CI : local 10 chiffres (07…) + E.164 225… */
function normalizeCiPhone(raw) {
  let digits = cleanPhone(String(raw || "")).replace(/\D/g, "");
  if (digits.startsWith("225") && digits.length === 13) {
    digits = digits.slice(3);
  }
  if (digits.length === 9) digits = "0" + digits;
  return digits;
}

const fileToBase64 = (file) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = (error) => reject(error);
  });
};

const uploadToCloudinary = async (file) => {
  if (!file || !(file instanceof File) || file.size === 0) {
    throw new Error("Fichier invalide.");
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error(`"${file.name}" dépasse 8 Mo.`);
  }
  const formData = new FormData();
  formData.append("file", file);
  formData.append("upload_preset", CLOUDINARY_PRESET);

  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD}/image/upload`,
    { method: "POST", body: formData }
  );
  const responseText = await res.text();
  if (!res.ok) {
    let msg = "Échec du téléversement.";
    try {
      msg = JSON.parse(responseText)?.error?.message || msg;
    } catch {}
    throw new Error(`Cloudinary ${res.status}: ${msg}`);
  }
  return JSON.parse(responseText).secure_url;
};

const setDocWithRetry = async (ref, payload, maxRetries = 5) => {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      await setDoc(ref, payload);
      return;
    } catch (err) {
      const isPermission =
        err.code === "permission-denied" ||
        err.code === "firestore/permission-denied";
      if (isPermission && attempt < maxRetries) {
        if (auth.currentUser) await auth.currentUser.getIdToken(true);
        await new Promise((res) => setTimeout(res, attempt * 1000));
      } else {
        throw err;
      }
    }
  }
};

export default function PageInscriptionClient() {
  const navigate = useNavigate();
  const location = useLocation();
  const googleData = location.state || {};
  const isGoogleAuth = !!googleData.uid;

  const [nomComplet, setNomComplet] = useState(
    googleData.displayName
      ? googleData.displayName.toUpperCase().trim()
      : ""
  );
  const [telephone, setTelephone] = useState("");
  const [pattern, setPattern] = useState([]);
  const [cniFile, setCniFile] = useState(null);
  const [cniPreview, setCniPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState("");
  const [manualInputAllowed, setManualInputAllowed] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  // --- FONCTION DE SECOURS VIA GROQ API (LLAMA) ---
  const extractDataWithGroqFallback = async () => {
    try {
      setLoadingStep("Basculement sur l'alternative Groq (IA)...");
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${GROQ_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          messages: [
            { 
              role: "user", 
              content: "Le service d'extraction d'image a atteint son quota. Veuillez autoriser la saisie manuelle et renvoyer un message d'instruction court." 
            }
          ],
          temperature: 0.1
        })
      });

      if (response.ok) {
        toast.info("Quota principal atteint : Saisie manuelle du nom autorisée.");
        setManualInputAllowed(true);
      } else {
        setManualInputAllowed(true);
      }
    } catch (e) {
      console.warn("Erreur Groq fallback:", e);
      setManualInputAllowed(true);
    }
  };

  // --- EXTRACTION AUTOMATIQUE AVEC GESTION DES QUOTAS ET FALLBACK ---
  const extractDataWithGemini = async (file) => {
    try {
      setLoading(true);
      setLoadingStep("Analyse de la CNI par le serveur Mambo...");

      const base64Data = await fileToBase64(file);

      const response = await fetch(`${BACKEND_API_URL}/api/extract-cni`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: base64Data,
          mimeType: file.type || "image/jpeg",
        }),
      });

      const data = await response.json();

      // Gestion spécifique du dépassement de quota (429 ou message de quota)
      const errMessage = data.error || "";
      const isQuotaError = response.status === 429 || errMessage.includes("quota") || errMessage.includes("Exceeded");

      if (!response.ok || !data.success || isQuotaError) {
        if (isQuotaError) {
          console.warn("⚠️ Quota Gemini atteint. Activation du plan de secours Groq / Saisie manuelle.");
          await extractDataWithGroqFallback();
          return;
        }
        throw new Error(errMessage || "Erreur lors de l'analyse par l'IA.");
      }

      const extractedText = data.text;

      if (extractedText && extractedText.length > 3) {
        const cleanName = extractedText.replace(/^(NOM|PRENOMS|NOM ET PRENOMS)[\s:]*/gi, "").trim().toUpperCase();
        setNomComplet(cleanName);
        toast.success(`Nom extrait avec succès : ${cleanName}`);
      } else {
        toast.warn("Impossible d'extraire automatiquement. Veuillez saisir votre nom.");
        setManualInputAllowed(true);
      }
    } catch (err) {
      console.error("Erreur OCR / Quota:", err);
      toast.warn("Service IA momentanément saturé. Saisie manuelle activée.");
      setManualInputAllowed(true);
    } finally {
      setLoading(false);
      setLoadingStep("");
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();

    const phoneLocal = normalizeCiPhone(telephone);
    if (phoneLocal.length !== 10) {
      return toast.error(
        "Numéro WhatsApp invalide (10 chiffres, ex: 0700000000)."
      );
    }
    const phoneE164 = "225" + phoneLocal;
    const patternString = pattern.join("-");

    const cleanNom = nomComplet.trim().toUpperCase();

    if (!cleanNom || cleanNom.length < 3) {
      return toast.error("Veuillez renseigner votre nom complet.");
    }
    if (!isGoogleAuth && pattern.length < 3) {
      return toast.error("Schéma de sécurité trop court (3 points min).");
    }
    if (!cniFile) {
      return toast.error("La photo de votre CNI est obligatoire.");
    }

    setLoading(true);

    try {
      try {
        const [s1, s2] = await Promise.all([
          getDocs(
            query(collection(db, "users"), where("telephone", "==", phoneLocal))
          ),
          getDocs(
            query(collection(db, "users"), where("telephone", "==", phoneE164))
          ),
        ]);
        if (!s1.empty || !s2.empty) {
          setLoading(false);
          return toast.error("Ce numéro est déjà associé à un compte.");
        }
      } catch (readErr) {
        console.warn("Vérification doublon :", readErr.code);
      }

      setLoadingStep("Téléversement de la pièce d'identité...");
      const finalCniURL = await uploadToCloudinary(cniFile);

      setLoadingStep("Création de vos accès sécurisés...");
      let user = null;
      const technicalEmail = `${phoneLocal}@livraison-moto.firebaseapp.com`.toLowerCase();

      if (!isGoogleAuth) {
        const technicalPassword = generatePatternPassword(pattern, phoneLocal);
        const userCredential = await createUserWithEmailAndPassword(
          auth,
          technicalEmail,
          technicalPassword
        );
        user = userCredential.user;
      } else {
        user = auth.currentUser;
      }

      setLoadingStep("Mise à jour du profil...");
      await updateProfile(user, {
        displayName: cleanNom,
      });
      await user.getIdToken(true);
      await new Promise((res) => setTimeout(res, 1000));

      setLoadingStep("Finalisation de l'espace client...");

      const finalData = {
        uid: user.uid,
        role: "client",
        nom: cleanNom,
        nomComplet: cleanNom,
        telephone: phoneLocal,
        telephoneE164: phoneE164,
        phone: phoneLocal,
        whatsappLid: "",
        email: technicalEmail,
        technicalEmail,
        photoURL: "",
        cniURL: finalCniURL,
        contactSaved: false,
        method: isGoogleAuth ? "google" : "pattern",
        mamboLockPattern: isGoogleAuth ? "" : patternString,
        isCertified: !!finalCniURL,
        isActive: true,
        solde: 0,
        createdAt: serverTimestamp(),
      };

      await setDocWithRetry(doc(db, "users", user.uid), finalData);

      await setDocWithRetry(doc(db, "phoneIndex", phoneE164), {
        uid: user.uid,
        email: technicalEmail,
        role: "client",
        telephone: phoneLocal,
        telephoneE164: phoneE164,
        mamboLockPattern: isGoogleAuth ? "" : patternString,
        method: isGoogleAuth ? "google" : "pattern",
        createdAt: serverTimestamp(),
      });

      setLoadingStep("");
      toast.success("Votre compte client a été créé avec succès !");
      setTimeout(() => navigate("/client-home"), 1500);
    } catch (err) {
      console.error("Erreur Inscription Client:", err.code, err.message);
      setLoadingStep("");
      if (err.code === "auth/email-already-in-use") {
        toast.error("Ce numéro possède déjà un compte.");
      } else if (err.code === "permission-denied") {
        toast.error("Erreur Firestore. Réessayez.");
      } else {
        toast.error(
          authErrorMessage(err.code) || "Erreur lors de la création."
        );
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="premium-container">
      <ToastContainer theme="dark" position="top-center" limit={1} />
      <div className="premium-header">
        <button type="button" className="back-btn" onClick={() => navigate(-1)}><ArrowLeft size={20}/></button>
        <h1>REJOINDRE L'ÉQUIPE MAMBO</h1>
        <p>Inscription Client Partenaire</p>
      </div>
      <div className="card-header">
          <span style={{fontSize:'12px', fontWeight:'bold'}}>IDENTITÉ</span></div>

      <div className="premium-scroll-zone">
        <form onSubmit={handleRegister} className="auth-form">
          {/* UPLOAD CNI */}
          <div
            className="cni-upload-box"
            onClick={() => !loading && document.getElementById("cniInput").click()}
          >
            {cniPreview ? (
              <div className="cni-preview">
                <img src={cniPreview} alt="CNI" />
              </div>
            ) : (
              <div className="cni-placeholder">
                <CreditCard size={30} color="#10b981" />
                <span>IMPORTER LA PHOTO DE LA CNI</span>
              </div>
            )}
            <input
              id="cniInput"
              type="file"
              accept="image/*"
              hidden
              onChange={async (e) => {
                const file = e.target.files[0];
                if (file) {
                  setCniFile(file);
                  setCniPreview(URL.createObjectURL(file));
                  await extractDataWithGemini(file);
                }
              }}
            />
          </div>

          {/* AFFICHAGE DU NOM (AUTO OU SAISIE MANUELLE EN CAS DE QUOTA) */}
          {nomComplet && !manualInputAllowed && (
            <div
              style={{
                background: "rgba(16, 185, 129, 0.1)",
                border: "1px solid #10b981",
                borderRadius: "12px",
                padding: "12px",
                display: "flex",
                alignItems: "center",
                gap: "10px",
                color: "#10b981",
                fontSize: "13px",
                fontWeight: "700",
              }}
            >
              <CheckCircle size={18} />
              <span>Nom détecté : {nomComplet}</span>
            </div>
          )}

          {manualInputAllowed && (
            <div className="input-field" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '5px' }}>
              <span style={{ fontSize: '11px', color: '#10b981', fontWeight: 'bold' }}>
                Saisie manuelle du nom (Quota IA atteint) :
              </span>
              <input
                type="text"
                placeholder="ENTREZ VOTRE NOM ET PRÉNOMS"
                value={nomComplet}
                onChange={(e) => setNomComplet(e.target.value.toUpperCase())}
                required
                style={{ width: '100%', padding: '10px', background: 'rgba(255,255,255,0.05)', border: '1px solid #10b981', borderRadius: '8px', color: '#fff' }}
              />
            </div>
          )}

          <div className="input-field">
            <Phone size={18} className="icon" />
            <input
              type="tel"
              placeholder="NUMÉRO WHATSAPP (Ex: 0707070707)"
              value={telephone}
              onChange={(e) => setTelephone(e.target.value)}
              required
            />
          </div>

          {!isGoogleAuth && (
            <div className="pattern-login-section">
              <div className="lock-title">
                <Lock size={14} /> DÉFINISSEZ VOTRE SCHÉMA D&apos;ACCÈS
              </div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "center",
                  touchAction: "none",
                }}
              >
                <MamboLock
                  onChange={(val) => setPattern(val)}
                  loading={loading}
                  size={210}
                />
              </div>
            </div>
          )}

          {loading && loadingStep && (
            <div
              className="loading-step-indicator"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                background: "rgba(16, 185, 129, 0.1)",
                border: "1px solid #10b981",
                borderRadius: "12px",
                padding: "12px",
                margin: "15px 0",
                fontSize: "12px",
                fontWeight: "700",
                color: "#10b981",
              }}
            >
              <Loader2 className="animate-spin" size={16} />
              <span>{loadingStep}</span>
            </div>
          )}

          <button
            type="submit"
            className="login-btn"
            disabled={
              loading ||
              !nomComplet ||
              (!isGoogleAuth && pattern.length < 3)
            }
            style={
              loading || !nomComplet
                ? {
                    backgroundColor: "#cbd5e1",
                    opacity: 0.6,
                    cursor: "not-allowed",
                    backgroundImage: "none",
                  }
                : {}
            }
          >
            {loading ? (
              <Loader2 className="animate-spin" size={24} />
            ) : (
              "CONFIRMER L'INSCRIPTION"
            )}
          </button>
        </form>
      </div>
    </div>
  );
}