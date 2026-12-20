import React, { useState, useEffect } from "react";
import { auth, db } from "../firebase";
import { createUserWithEmailAndPassword, updateProfile } from "firebase/auth";
import ConsentCheckbox from "../components/ConsentCheckbox";
import { TERMS_VERSION } from "../legal/legalConfig";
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
} from "lucide-react";
import {
  cleanPhone,
  authErrorMessage,
  generatePatternPassword,
  securePattern,
} from "../mamboUtils";
import "react-toastify/dist/ReactToastify.css";
import "./PageInscriptionClient.css";

/** Normalise CI : local 10 chiffres (07…) + E.164 225… */
function normalizeCiPhone(raw) {
  let digits = cleanPhone(String(raw || "")).replace(/\D/g, "");
  if (digits.startsWith("225") && digits.length === 13) {
    digits = digits.slice(3);
  }
  if (digits.length === 9) digits = "0" + digits;
  return digits;
}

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
  const [loading, setLoading] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [loadingStep, setLoadingStep] = useState("");

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const handleRegister = async (e) => {
    e.preventDefault();

    const phoneLocal = normalizeCiPhone(telephone);
    if (phoneLocal.length !== 10) {
      return toast.error(
        "Numéro WhatsApp invalide (10 chiffres, ex: 0700000000)."
      );
    }
    const phoneE164 = "225" + phoneLocal;

    const cleanNom = nomComplet.trim().toUpperCase();

    if (!cleanNom || cleanNom.length < 3) {
      return toast.error("Veuillez renseigner votre nom complet.");
    }
    if (!isGoogleAuth && pattern.length < 5) {
      return toast.error("Schéma de sécurité trop court (5 points minimum).");
    }
    if (!acceptTerms) {
      return toast.error("Vous devez accepter les conditions d'utilisation et la politique de confidentialité.");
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
        contactSaved: false,
        method: isGoogleAuth ? "google" : "pattern",
        isActive: true,
        solde: 0,
        termsVersion: TERMS_VERSION,
        termsAcceptedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      };

      await setDocWithRetry(doc(db, "users", user.uid), finalData);

      await setDocWithRetry(doc(db, "phoneIndex", phoneE164), {
        uid: user.uid,
        email: technicalEmail,
        role: "client",
        telephone: phoneLocal,
        telephoneE164: phoneE164,
        method: isGoogleAuth ? "google" : "pattern",
        createdAt: serverTimestamp(),
      });

      if (!isGoogleAuth) {
        setLoadingStep("Sécurisation du schéma...");
        try {
          await securePattern(pattern, "register");
        } catch (secErr) {
          console.warn("securePattern :", secErr.message);
          toast.warning("Compte créé. Votre schéma sera sécurisé à votre première connexion.");
        }
      }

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
          <div className="input-field">
            <input
              type="text"
              placeholder="NOM ET PRÉNOMS"
              value={nomComplet}
              onChange={(e) => setNomComplet(e.target.value.toUpperCase())}
              autoComplete="name"
              required
            />
          </div>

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
                  size={180}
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

          <ConsentCheckbox checked={acceptTerms} onChange={setAcceptTerms} role="client" />

          <button
            type="submit"
            className="login-btn"
            disabled={
              loading ||
              !acceptTerms ||
              !nomComplet ||
              (!isGoogleAuth && pattern.length < 5)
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