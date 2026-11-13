import React, { useState } from "react";
import { auth, db } from "../firebase";
import {
  signInWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { useNavigate, Link } from "react-router-dom";
import { toast, ToastContainer } from "react-toastify";
import MamboLock from "../components/MamboLock";
import { Phone, Loader2, ArrowLeft, RefreshCcw, Shield } from "lucide-react";
import {
  cleanPhone,
  authErrorMessage,
  generatePatternPassword,
} from "../mamboUtils";
import "react-toastify/dist/ReactToastify.css";
import "./LoginClient.css";

function normalizeCiPhone(raw) {
  let digits = cleanPhone(String(raw || "")).replace(/\D/g, "");
  if (digits.startsWith("225") && digits.length === 13) {
    digits = digits.slice(3);
  }
  if (digits.length === 9) digits = "0" + digits;
  return digits;
}

const LOCK_SIZE = 200;

// Logo Google (réutilisé par l'onglet et par le bouton)
function GoogleIcon({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.13 0-5.78-2.11-6.73-4.96H1.18v3.15C3.15 21.32 7.23 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.24c-.25-.72-.38-1.49-.38-2.24s.13-1.52.38-2.24V6.6H1.18C.43 8.12 0 9.81 0 12s.43 3.88 1.18 5.4l4.09-3.16z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.23 0 3.15 2.68 1.18 6.6l4.09 3.15c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

export default function LoginClient() {
  const navigate = useNavigate();

  const [loginMethod, setLoginMethod] = useState("pattern");
  const [telephone, setTelephone] = useState("+225");
  const [pattern, setPattern] = useState([]);
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [fetchedIndexData, setFetchedIndexData] = useState(null);
  const [fetchedPhoneLocal, setFetchedPhoneLocal] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const verifyAndRedirect = async (user) => {
    let userDoc = await getDoc(doc(db, "users", user.uid));
    if (!userDoc.exists()) {
      userDoc = await getDoc(doc(db, "user", user.uid));
    }

    if (userDoc.exists()) {
      const userData = userDoc.data();
      if (userData.role === "client" || !userData.role) {
        
        setTimeout(() => navigate("/client-home"), 1000);
      } else {
        toast.error("Ce compte n'est pas un compte client.");
        auth.signOut();
      }
    } else {
      toast.warn("Finalisation de votre profil requise.");
      setTimeout(
        () =>
          navigate("/inscription-client", {
            state: {
              uid: user.uid,
              email: user.email,
              displayName: user.displayName,
              photoURL: user.photoURL,
            },
          }),
        1200
      );
    }
  };

  const handleVerifyPhone = async (e) => {
    e.preventDefault();
    if (loading) return;

    const phoneLocal = normalizeCiPhone(telephone);
    if (phoneLocal.length !== 10) {
      return toast.error("Numéro WhatsApp invalide (10 chiffres requis).");
    }

    const phoneE164 = "225" + phoneLocal;
    setLoading(true);

    try {
      const indexSnap = await getDoc(doc(db, "phoneIndex", phoneE164));
      if (!indexSnap.exists()) {
        setLoading(false);
        return toast.error("Aucun compte client associé à ce numéro.");
      }

      const indexData = indexSnap.data();
      const userRole = (indexData.role || "").toLowerCase().trim();
      if (userRole && userRole !== "client") {
        setLoading(false);
        return toast.error("Ce numéro n'est pas associé à un compte client.");
      }

      setFetchedIndexData(indexData);
      setFetchedPhoneLocal(phoneLocal);
      setPhoneVerified(true);
      toast.success("Numéro vérifié. Tracez votre schéma de sécurité.");
    } catch (error) {
      console.error("Erreur de vérification numéro :", error);
      toast.error("Erreur lors de la vérification du numéro.");
    } finally {
      setLoading(false);
    }
  };

  const handlePatternLogin = async (e) => {
    if (e) e.preventDefault();
    if (loading) return;

    if (pattern.length < 3) {
      return toast.error("Schéma trop court (3 points minimum).");
    }

    setLoading(true);
    try {
      let technicalEmail =
        fetchedIndexData?.email ||
        `${fetchedPhoneLocal}@livraison-moto.firebaseapp.com`.toLowerCase();
      const technicalPassword = generatePatternPassword(
        pattern,
        fetchedPhoneLocal
      );

      let userCredential;
      try {
        userCredential = await signInWithEmailAndPassword(
          auth,
          technicalEmail,
          technicalPassword
        );
      } catch (signInErr) {
        if (
          signInErr.code === "auth/user-not-found" ||
          signInErr.code === "auth/invalid-credential" ||
          signInErr.code === "auth/wrong-password"
        ) {
          const legacyEmail =
            `225${fetchedPhoneLocal}@livraison-moto.firebaseapp.com`.toLowerCase();
          userCredential = await signInWithEmailAndPassword(
            auth,
            legacyEmail,
            technicalPassword
          );
        } else {
          throw signInErr;
        }
      }

      await verifyAndRedirect(userCredential.user);
    } catch (err) {
      console.error("Erreur Connexion Schéma :", err);
      if (
        err.code === "auth/wrong-password" ||
        err.code === "auth/invalid-credential"
      ) {
        toast.error("Schéma incorrect. Veuillez réessayer.");
      } else {
        toast.error(authErrorMessage(err.code));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleBack = () => {
    // Page d'accueil s'il n'y a pas d'historique
    if (window.history.length > 1) navigate(-1);
    else navigate("/");
  };

  const handleResetPattern = () => {
    setPhoneVerified(false);
    setPattern([]);
  };

  const handleGoogleLogin = async () => {
    setGoogleLoading(true);
    const provider = new GoogleAuthProvider();
    try {
      const result = await signInWithPopup(auth, provider);
      await verifyAndRedirect(result.user);
    } catch (err) {
      console.error("Erreur Connexion Google :", err);
      toast.error(authErrorMessage(err.code));
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div className="lc-root">
      <ToastContainer theme="dark" position="top-center" limit={1} />

      {/* HEADER COMPACT COLLÉ EN HAUT */}
      <header className="lc-header">
        <button type="button" className="lc-back-btn" onClick={handleBack} aria-label="Retour">
          <ArrowLeft size={20} />
        </button>
        <div className="lc-header-text">
          <h1 className="lc-title">
            ESPACE CLIENT <span>MAMBO</span>
          </h1>
          <p className="lc-subtitle">Connexion Sécurisée</p>
        </div>
      </header>

      <div className="lc-wrapper">
        <div className="lc-card">
          {/* ONGLETS */}
          <div className="lc-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={loginMethod === "pattern"}
              className={`lc-tab ${loginMethod === "pattern" ? "is-active" : ""}`}
              onClick={() => setLoginMethod("pattern")}
            >
              <Shield size={16} />
              <span>Schéma</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={loginMethod === "google"}
              className={`lc-tab ${loginMethod === "google" ? "is-active" : ""}`}
              onClick={() => setLoginMethod("google")}
            >
              <GoogleIcon size={16} />
              <span>Google</span>
            </button>
          </div>

          {/* MODE SCHÉMA */}
          {loginMethod === "pattern" && (
            <div>
              {!phoneVerified ? (
                <form onSubmit={handleVerifyPhone} className="lc-form">
                  <div className="lc-field">
                    <Phone size={18} className="lc-field-icon" />
                    <input
                      className="lc-input"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder="NUMÉRO WHATSAPP (Ex: 0707070707)"
                      value={telephone}
                      onChange={(e) => setTelephone(e.target.value)}
                      required
                    />
                  </div>

                  <button type="submit" className="lc-btn" disabled={loading}>
                    {loading ? <Loader2 className="lc-spin" size={20} /> : "SUIVANT"}
                  </button>
                </form>
              ) : (
                <div className="lc-pattern">
                  <div className="lc-lock-title">
                    <Shield size={14} /> Schéma pour {telephone}
                  </div>

                  <div className="lc-lock">
                    <MamboLock
                      onChange={(pat) => setPattern(pat)}
                      onComplete={(pat) => setPattern(pat)}
                      loading={loading}
                      size={LOCK_SIZE}
                    />
                  </div>

                  <div className="lc-pattern-actions">
                    <button
                      type="button"
                      className="lc-retry-btn"
                      onClick={handleResetPattern}
                      aria-label="Changer de numéro"
                    >
                      <RefreshCcw size={18} />
                    </button>

                    <button
                      type="button"
                      className="lc-btn lc-btn--grow"
                      onClick={handlePatternLogin}
                      disabled={loading || pattern.length < 3}
                    >
                      {loading ? <Loader2 className="lc-spin" size={20} /> : "VALIDER LE SCHÉMA"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* MODE GOOGLE */}
          {loginMethod === "google" && (
            <div>
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={googleLoading}
                className="lc-btn lc-btn--google"
              >
                {googleLoading ? (
                  <Loader2 className="lc-spin" size={20} />
                ) : (
                  <>
                    <GoogleIcon size={20} />
                    <span>Continuer avec Google</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* FOOTER */}
          <footer className="lc-footer">
            <p>Nouveau sur Mambo ?</p>
            <Link to="/inscription-client" className="lc-signup-link">
              Créer un compte client
            </Link>
          </footer>
        </div>
      </div>
    </div>
  );
}