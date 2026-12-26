import React, { useState } from "react";
import { auth, db } from "../firebase";
import { GoogleAuthProvider, signInWithPopup, signOut } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { useNavigate, Link } from "react-router-dom";
import { toast, ToastContainer } from "react-toastify";
import MamboLock from "../components/MamboLock";
import { Lock, LogIn, ChevronRight, Phone, Loader2, ArrowLeft, Store, RefreshCcw } from "lucide-react";
import { cleanPhone, patternLogin } from "../mamboUtils";
import "react-toastify/dist/ReactToastify.css";
import "./VendeurAuth.css";

const MIN_PATTERN_POINTS = 4;

const normalizePhoneLocal = (rawPhone) => {
  let digits = cleanPhone(rawPhone).replace(/\D/g, "");
  if (digits.startsWith("225") && digits.length === 13) {
    digits = digits.slice(3);
  }
  if (digits.length === 9) digits = "0" + digits;
  return digits;
};

const isNetworkOrProxyError = (error) => {
  const code = String(error?.code || "").toLowerCase();
  const status = Number(error?.status || error?.statusCode || 0);
  const message = String(error?.message || "").toLowerCase();

  return (
    [500, 502, 503, 504].includes(status) ||
    code.includes("unavailable") ||
    code.includes("network") ||
    message.includes("failed to fetch") ||
    message.includes("networkerror") ||
    message.includes("load failed") ||
    message.includes("timeout")
  );
};

export default function VendeurLogin() {
  const navigate = useNavigate();
  const [telephone, setTelephone] = useState("+225");
  const [pattern, setPattern] = useState([]);
  const [lockResetKey, setLockResetKey] = useState(0);

  // États de contrôle progressif de l'interface
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [showFallbackScreen, setShowFallbackScreen] = useState(false);
  const [, setFetchedIndexData] = useState(null); // lu plus nulle part (le serveur vérifie le schéma)
  const [fetchedPhoneLocal, setFetchedPhoneLocal] = useState("");
  const [loginErrorMessage, setLoginErrorMessage] = useState("");

  const [loading, setLoading] = useState(false);

  const resetPatternSelection = () => {
    setPattern([]);
    setLoginErrorMessage("");
    setLockResetKey((prev) => prev + 1);
  };

  const handleResetFlow = () => {
    setPhoneVerified(false);
    setShowFallbackScreen(false);
    setPattern([]);
    setFetchedIndexData(null);
    setFetchedPhoneLocal("");
    setLoginErrorMessage("");
    setLockResetKey((prev) => prev + 1);
  };

  // ÉTAPE 1 : Validation du numéro de téléphone pour afficher le schéma
  const handleVerifyPhone = async (e) => {
    e.preventDefault();
    if (loading) return;

    const phoneLocal = normalizePhoneLocal(telephone);

    if (phoneLocal.length !== 10) {
      return toast.error("Numéro WhatsApp invalide (10 chiffres, ex: 0700000000).");
    }

    const phoneE164 = "225" + phoneLocal;

    setLoading(true);
    setLoginErrorMessage("");
    try {
      const indexSnap = await getDoc(doc(db, "phoneIndex", phoneE164));
      if (!indexSnap.exists()) {
        return toast.error("Aucun compte vendeur associé à ce numéro de téléphone.");
      }

      const indexData = indexSnap.data();
      const userRole = (indexData.role || "").toLowerCase().trim();

      if (userRole !== "vendeur" && userRole !== "admin") {
        return toast.error("Accès refusé : ce numéro n'appartient pas à un compte vendeur.");
      }

      setFetchedIndexData(indexData);
      setFetchedPhoneLocal(phoneLocal);
      setPhoneVerified(true);
      setShowFallbackScreen(false);
      setPattern([]);
      setLockResetKey((prev) => prev + 1);
      toast.success(`Numéro reconnu. Tracez votre schéma (${MIN_PATTERN_POINTS} points minimum).`);
    } catch (error) {
      console.error("Verify Phone Error:", error);
      toast.error(
        isNetworkOrProxyError(error)
          ? "Connexion Firestore/réseau interrompue. Vérifiez votre accès internet ou réessayez."
          : "Erreur lors de la vérification du numéro."
      );
    } finally {
      setLoading(false);
    }
  };

  // Connexion standard (via schéma vérifié par le serveur)
  const executeStandardLogin = async (patternToUse, { openFallbackOnError = true } = {}) => {
    if (loading) return false;
    if (!fetchedPhoneLocal) {
      toast.error("Veuillez d'abord vérifier votre numéro de téléphone.");
      return false;
    }
    if (!Array.isArray(patternToUse) || patternToUse.length < MIN_PATTERN_POINTS) {
      const msg = `Schéma trop court : reliez au moins ${MIN_PATTERN_POINTS} points.`;
      setLoginErrorMessage(msg);
      toast.warning(msg);
      return false;
    }

    setLoading(true);
    setLoginErrorMessage("");
    try {
      await patternLogin(fetchedPhoneLocal, patternToUse);
      setShowFallbackScreen(false);
      navigate("/vendeur-dashboard", { replace: true });
      return true;
    } catch (error) {
      console.error("Standard Login Error:", error);
      let friendlyMessage = "Échec de la connexion standard.";

      if (["auth/wrong-password", "auth/invalid-credential", "auth/user-not-found"].includes(error?.code)) {
        friendlyMessage = "Schéma incorrect pour ce numéro.";
      } else if (error?.code === "auth/too-many-requests") {
        friendlyMessage = error.message || "Trop de tentatives. Réessayez dans quelques minutes.";
      } else if (Number(error?.status || error?.statusCode || 0) === 500) {
        friendlyMessage = "Erreur serveur (HTTP 500). Réessayez dans un instant.";
      } else if (isNetworkOrProxyError(error)) {
        friendlyMessage =
          "Proxy ou serveur inaccessible (502/503/réseau). Vérifiez le serveur local ou Render puis réessayez.";
      } else if (String(error?.code || "").startsWith("mambo/")) {
        friendlyMessage = error.message || friendlyMessage;
      }

      setLoginErrorMessage(friendlyMessage);
      toast.error(friendlyMessage);
      if (openFallbackOnError) {
        setShowFallbackScreen(true);
      }
      return false;
    } finally {
      setLoading(false);
    }
  };

  // ÉTAPE 2 : Mise à jour du schéma sans couper la sélection à 4 points
  const handlePatternChange = (val) => {
    const nextPattern = Array.isArray(val) ? val : [];
    setPattern(nextPattern);
    if (loginErrorMessage) setLoginErrorMessage("");
  };

  // Validation manuelle du schéma (dès >= 4 points)
  const handleVerifyPattern = async () => {
    if (pattern.length < MIN_PATTERN_POINTS) {
      const msg = `Avertissement : le schéma doit contenir au moins ${MIN_PATTERN_POINTS} points (${pattern.length}/${MIN_PATTERN_POINTS}).`;
      setLoginErrorMessage(msg);
      return toast.warning(msg);
    }
    await executeStandardLogin(pattern, { openFallbackOnError: false });
  };

  // ÉTAPE 3A : Nouvelle tentative manuelle (depuis l'écran de secours)
  const handleFinalStandardLogin = async () => {
    await executeStandardLogin(pattern, { openFallbackOnError: true });
  };

  // ÉTAPE 3B : Connexion Google directe (sans réécriture de phoneIndex depuis le client)
  const handleGoogleLogin = async () => {
    if (loading) return;
    setLoading(true);
    setLoginErrorMessage("");
    try {
      const provider = new GoogleAuthProvider();
      const googleCreds = await signInWithPopup(auth, provider);
      const googleUser = googleCreds.user;

      const ownSnap = await getDoc(doc(db, "users", googleUser.uid));
      const ownRole = ownSnap.exists() ? String(ownSnap.data().role || "").toLowerCase().trim() : "";
      if (ownRole !== "vendeur" && ownRole !== "admin") {
        await signOut(auth);
        toast.error("Ce compte Google n'est lié à aucun compte vendeur. Connectez-vous avec votre numéro et votre schéma.");
        return;
      }

      navigate("/vendeur-dashboard", { replace: true });
    } catch (error) {
      console.error("Google Login Error:", error);
      toast.error("Échec de la connexion avec Google.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="vendeur-auth-page">
      <ToastContainer theme="dark" position="top-center" />

      <button className="back-btn" onClick={() => navigate("/")} type="button">
        <ArrowLeft size={20} />
      </button>

      <div className="scrollable-page">
        <div className="auth-container">

          <div className="auth-header">
            <div className="vendeur-badge">
              <Store size={28} color="#ffffff" />
            </div>
            <h1>Espace Vendeur</h1>
            <p>Connexion Partenaire Mambo</p>
          </div>

          {/* PHASES DE CONNEXION PROGRESSIVES */}
          {!phoneVerified ? (
            /* 1. SAISIE DU NUMÉRO */
            <form onSubmit={handleVerifyPhone} className="auth-form">
              <div className="input-group">
                <Phone size={18} className="input-icon" />
                <input
                  type="tel"
                  placeholder="Numéro WhatsApp (Ex: 0700000000)"
                  value={telephone}
                  onChange={(e) => setTelephone(e.target.value)}
                  required
                />
              </div>
              <button type="submit" className="submit-btn" disabled={loading}>
                {loading ? <Loader2 className="animate-spin" size={20} /> : <>CONTINUER <ChevronRight size={18} /></>}
              </button>
            </form>
          ) : !showFallbackScreen ? (
            /* 2. SAISIE DU SCHÉMA DE SÉCURITÉ (VALIDATION MANUELLE DÈS 4 POINTS) */
            <div className="auth-form">
              <div className="pattern-section">
                <div className="pattern-label">
                  <Lock size={14} /> DÉVERROUILLER ({pattern.length}/{MIN_PATTERN_POINTS} POINTS MIN)
                </div>
                <div className="pattern-wrapper">
                  <MamboLock
                    key={lockResetKey}
                    onChange={handlePatternChange}
                    loading={loading}
                    size={180}
                  />
                </div>
                {pattern.length > 0 && pattern.length < MIN_PATTERN_POINTS && (
                  <p style={{ color: "#d97706", fontSize: "12px", fontWeight: "700", marginTop: "6px" }}>
                    Avertissement : {MIN_PATTERN_POINTS} points minimum requis pour valider le schéma.
                  </p>
                )}
                {loginErrorMessage && (
                  <p style={{ color: "#dc2626", fontSize: "12px", fontWeight: "700", marginTop: "6px" }}>
                    {loginErrorMessage}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={handleVerifyPattern}
                className="submit-btn"
                disabled={loading || pattern.length < MIN_PATTERN_POINTS}
              >
                {loading ? <Loader2 className="animate-spin" size={20} /> : <>VALIDER LE SCHÉMA <LogIn size={18} /></>}
              </button>
              <div style={{ display: "flex", gap: "8px", justifyContent: "center", marginTop: "6px" }}>
                <button
                  type="button"
                  onClick={resetPatternSelection}
                  disabled={loading}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "#64748b",
                    fontSize: "12px",
                    fontWeight: "700",
                    cursor: "pointer",
                  }}
                >
                  Effacer le schéma
                </button>
                <button
                  type="button"
                  onClick={() => setShowFallbackScreen(true)}
                  disabled={loading}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "#64748b",
                    fontSize: "12px",
                    fontWeight: "700",
                    cursor: "pointer",
                  }}
                >
                  Options de secours / Google
                </button>
              </div>
              <button
                type="button"
                onClick={handleResetFlow}
                disabled={loading}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#64748b",
                  fontSize: "12px",
                  fontWeight: "700",
                  marginTop: "6px",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  width: "100%",
                }}
              >
                <RefreshCcw size={14} /> Changer de numéro
              </button>
            </div>
          ) : (
            /* 3. ÉCRAN DE SECOURS EN CAS D'ÉCHEC SERVEUR / RÉSEAU */
            <div className="auth-form" style={{ gap: "12px" }}>
              <p style={{ color: "#dc2626", fontSize: "12px", fontWeight: "700", marginBottom: "5px" }}>
                {loginErrorMessage || `Connexion en attente pour : ${telephone}`}
              </p>

              <button type="button" onClick={handleFinalStandardLogin} className="submit-btn" disabled={loading}>
                {loading ? <Loader2 className="animate-spin" size={20} /> : <>RÉESSAYER LA CONNEXION <LogIn size={18} /></>}
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowFallbackScreen(false);
                  resetPatternSelection();
                }}
                disabled={loading}
                className="google-auth-btn"
              >
                RETRACER LE SCHÉMA ({MIN_PATTERN_POINTS} POINTS MIN)
              </button>

              <div className="divider">OU</div>

              <button
                type="button"
                onClick={handleGoogleLogin}
                className="google-auth-btn"
                disabled={loading}
              >
                {loading ? (
                  <Loader2 className="animate-spin" size={20} color="#6366f1" />
                ) : (
                  <>
                    <svg width="18" height="18" viewBox="0 0 24 24">
                      <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"/>
                      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.95H1.2v3.15C3.16 21.32 7.23 24 12 24z"/>
                      <path fill="#FBBC05" d="M5.28 14.25c-.25-.72-.38-1.49-.38-2.25s.13-1.53.38-2.25V6.6H1.2C.43 8.15 0 9.92 0 12s.43 3.85 1.2 5.4l4.08-3.15z"/>
                      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.23 0 3.16 2.68 1.2 6.6l4.08 3.15c.95-2.84 3.6-4.95 6.72-4.95z"/>
                    </svg>
                    SE CONNECTER AVEC GOOGLE
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleResetFlow}
                disabled={loading}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#64748b",
                  fontSize: "12px",
                  fontWeight: "700",
                  marginTop: "6px",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  width: "100%",
                }}
              >
                <RefreshCcw size={14} /> Changer de numéro
              </button>
            </div>
          )}

          <div className="auth-footer">
            <Link to="/vendeur-signup" className="signup-link">
              REJOINDRE LA PLATEFORME EN TANT QUE VENDEUR <ChevronRight size={14} style={{ display: "inline", verticalAlign: "middle" }} />
            </Link>
          </div>

        </div>
      </div>
    </div>
  );
}