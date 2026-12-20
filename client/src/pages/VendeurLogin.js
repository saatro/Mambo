import React, { useState } from "react";
import { auth, db } from "../firebase";
import { GoogleAuthProvider, signInWithPopup, signOut } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { useNavigate, Link } from "react-router-dom";
import { toast, ToastContainer } from "react-toastify";
import MamboLock from "../components/MamboLock";
import { Lock, LogIn, ChevronRight, Phone, Loader2, ArrowLeft, Store } from "lucide-react";
import { cleanPhone, patternLogin } from "../mamboUtils";
import "react-toastify/dist/ReactToastify.css";
import "./VendeurAuth.css";

export default function VendeurLogin() {
  const navigate = useNavigate();
  const [telephone, setTelephone] = useState("+225");
  const [pattern, setPattern] = useState([]);
  
  // États de contrôle progressif de l'interface
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [patternVerified, setPatternVerified] = useState(false);
  const [, setFetchedIndexData] = useState(null); // lu plus nulle part (le serveur vérifie le schéma)
  const [fetchedPhoneLocal, setFetchedPhoneLocal] = useState("");
  
  const [loading, setLoading] = useState(false);

  // ÉTAPE 1 : Validation du numéro de téléphone pour afficher le schéma
  const handleVerifyPhone = async (e) => {
    e.preventDefault();
    if (loading) return;

    let digits = cleanPhone(telephone).replace(/\D/g, "");
    if (digits.startsWith("225") && digits.length === 13) {
      digits = digits.slice(3);
    }
    if (digits.length === 9) digits = "0" + digits;

    if (digits.length !== 10) {
      return toast.error("Numéro WhatsApp invalide (10 chiffres, ex: 0700000000).");
    }

    const phoneLocal = digits;
    const phoneE164 = "225" + phoneLocal;

    setLoading(true);
    try {
      const indexSnap = await getDoc(doc(db, "phoneIndex", phoneE164));
      if (!indexSnap.exists()) {
        setLoading(false);
        return toast.error("Aucun compte vendeur associé à ce numéro de téléphone.");
      }

      const indexData = indexSnap.data();
      const userRole = (indexData.role || "").toLowerCase().trim();

      if (userRole !== "vendeur" && userRole !== "admin") {
        setLoading(false);
        return toast.error("Accès refusé : ce numéro n'appartient pas à un compte vendeur.");
      }

      setFetchedIndexData(indexData);
      setFetchedPhoneLocal(phoneLocal);
      setPhoneVerified(true);
      toast.success("Numéro reconnu. Veuillez entrer votre schéma.");
    } catch (error) {
      console.error("Verify Phone Error:", error);
      toast.error("Erreur lors de la vérification du numéro.");
    } finally {
      setLoading(false);
    }
  };

  // ÉTAPE 2 : Validation du schéma (Pattern)
  const handleVerifyPattern = () => {
    if (pattern.length < 3) {
      return toast.error("Schéma de sécurité trop court (3 points min).");
    }

    // SÉCURITÉ : le schéma n'est plus comparé côté client (il n'est plus stocké dans phoneIndex).
    // La vérification réelle est faite par Firebase Auth lors de la connexion.

    setPatternVerified(true);
    toast.success("Schéma validé avec succès !");
  };

  // ÉTAPE 3A : Connexion standard (via schéma + mot de passe technique dérivé)
  const handleFinalStandardLogin = async () => {
    if (loading) return;
    setLoading(true);
    try {
      // Le schéma est vérifié par le serveur (blocage progressif + jeton Firebase)
      await patternLogin(fetchedPhoneLocal, pattern);
      navigate("/vendeur-dashboard", { replace: true });
    } catch (error) {
      console.error("Standard Login Error:", error);
      if (["auth/wrong-password","auth/invalid-credential","auth/user-not-found"].includes(error.code)) {
        toast.error("Schéma incorrect pour ce numéro.");
      } else if (error.code === "auth/too-many-requests") {
        toast.error(error.message || "Trop de tentatives. Réessayez dans quelques minutes.");
      } else {
        toast.error(String(error.code || "").startsWith("mambo/") ? error.message : "Échec de la connexion standard.");
      }
    } finally {
      setLoading(false);
    }
  };

  // ÉTAPE 3B : Connexion Google avec liaison automatique du profil Firestore pour le vendeur
  const handleGoogleLogin = async () => {
    if (loading) return;
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      const googleCreds = await signInWithPopup(auth, provider);
      const googleUser = googleCreds.user;
      
      // SÉCURITÉ : plus aucune copie de profil / réécriture de phoneIndex depuis le client.
      // Le compte Google doit déjà posséder son propre profil vendeur.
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
          ) : !patternVerified ? (
            /* 2. SAISIE DU SCHÉMA DE SÉCURITÉ */
            <div className="auth-form">
              <div className="pattern-section">
                <div className="pattern-label">
                  <Lock size={14} /> DÉVERROUILLER LA SESSION
                </div>
                <div className="pattern-wrapper">
                  <MamboLock onChange={(val) => setPattern(val)} loading={loading} size={180} />
                </div>
              </div>
              <button type="button" onClick={handleVerifyPattern} className="submit-btn" disabled={loading || pattern.length < 3}>
                {loading ? <Loader2 className="animate-spin" size={20} /> : <>VALIDER LE SCHÉMA <LogIn size={18} /></>}
              </button>
            </div>
          ) : (
            /* 3. OPTIONS FINALES : STANDARD OU GOOGLE */
            <div className="auth-form" style={{ gap: "12px" }}>
              <p style={{ color: "#059669", fontSize: "12px", fontWeight: "700", marginBottom: "5px" }}>
                Sécurité validée pour : {telephone}
              </p>

              <button type="button" onClick={handleFinalStandardLogin} className="submit-btn" disabled={loading}>
                {loading ? <Loader2 className="animate-spin" size={20} /> : <>ACCÉDER À MON TABLEAU DE BORD <LogIn size={18} /></>}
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