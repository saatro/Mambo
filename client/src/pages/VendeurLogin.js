import React, { useState } from "react";
import { auth, db } from "../firebase";
import { signInWithEmailAndPassword, GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { useNavigate, Link } from "react-router-dom";
import { toast, ToastContainer } from "react-toastify";
import MamboLock from "../components/MamboLock";
import { Lock, LogIn, ChevronRight, Phone, Loader2, ArrowLeft, Store, Shield, RefreshCcw } from "lucide-react";
import { cleanPhone, generatePatternPassword } from "../mamboUtils";
import "react-toastify/dist/ReactToastify.css";
import "./VendeurAuth.css";

export default function VendeurLogin() {
  const navigate = useNavigate();
  
  // Mode de connexion par onglets : 'pattern' (Schéma) ou 'google'
  const [loginMethod, setLoginMethod] = useState("pattern");

  const [telephone, setTelephone] = useState("+225");
  const [pattern, setPattern] = useState([]);
  
  // États de contrôle progressif de l'interface
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [fetchedIndexData, setFetchedIndexData] = useState(null);
  const [fetchedPhoneLocal, setFetchedPhoneLocal] = useState("");
  
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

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
      
    } catch (error) {
      console.error("Verify Phone Error:", error);
      toast.error("Erreur lors de la vérification du numéro.");
    } finally {
      setLoading(false);
    }
  };

  // ÉTAPE 2 : Connexion finale par Schéma (Pattern)
  const handlePatternLogin = async (e) => {
    if (e) e.preventDefault();
    if (loading) return;

    if (pattern.length < 3) {
      return toast.error("Schéma de sécurité trop court (3 points min).");
    }

    const inputPatternString = pattern.join("-");
    if (fetchedIndexData?.mamboLockPattern && fetchedIndexData.mamboLockPattern !== inputPatternString) {
      return toast.error("Code schéma incorrect pour ce numéro.");
    }

    setLoading(true);
    try {
      const technicalEmail = fetchedIndexData.email || `${fetchedPhoneLocal}@livraison-moto.firebaseapp.com`.toLowerCase();
      const technicalPassword = generatePatternPassword(pattern, fetchedPhoneLocal);
      
      try {
        await signInWithEmailAndPassword(auth, technicalEmail, technicalPassword);
      } catch (signInErr) {
        if (signInErr.code === 'auth/user-not-found' || signInErr.code === 'auth/invalid-credential' || signInErr.code === 'auth/wrong-password') {
          const legacyEmail = `225${fetchedPhoneLocal}@livraison-moto.firebaseapp.com`.toLowerCase();
          await signInWithEmailAndPassword(auth, legacyEmail, technicalPassword);
        } else {
          throw signInErr;
        }
      }


      // Auto-réparation : complète l'index et le profil des anciens comptes vendeurs
      // (créés avant l'ajout de telephoneE164). Non bloquant : la connexion ne dépend pas de cette étape.
      try {
        const cu = auth.currentUser;
        if (cu) {
          const phoneE164 = `225${fetchedPhoneLocal}`;
          if (!fetchedIndexData.telephoneE164 || !fetchedIndexData.method) {
            await setDoc(doc(db, "phoneIndex", phoneE164), {
              telephone: fetchedPhoneLocal,
              telephoneE164: phoneE164,
              method: fetchedIndexData.method || "pattern",
            }, { merge: true });
          }
          const uRef = doc(db, "users", cu.uid);
          const uSnap = await getDoc(uRef);
          if (uSnap.exists() && !uSnap.data().telephoneE164) {
            await setDoc(uRef, { telephoneE164: phoneE164 }, { merge: true });
          }
        }
      } catch (healErr) {
        console.warn("Auto-réparation du profil ignorée :", healErr?.code || healErr?.message);
      }

      setTimeout(() => {
        navigate("/vendeur-dashboard", { replace: true });
      }, 1000);
    } catch (error) {
      console.error("Standard Login Error:", error);
      if (error.code === 'auth/wrong-password' || error.code === 'auth/invalid-credential') {
        toast.error("Schéma incorrect.");
      } else {
        toast.error(error.message || "Échec de la connexion standard.");
      }
    } finally {
      setLoading(false);
    }
  };

  // ÉTAPE 3 : Connexion Google directe avec liaison automatique du profil Firestore
  const handleGoogleLogin = async () => {
    if (googleLoading) return;
    setGoogleLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      const googleCreds = await signInWithPopup(auth, provider);
      const googleUser = googleCreds.user;
      
      const existingUid = fetchedIndexData?.uid;

      if (existingUid && existingUid !== googleUser.uid) {
        const oldUserDocRef = doc(db, "users", existingUid);
        const oldUserSnap = await getDoc(oldUserDocRef);

        if (oldUserSnap.exists()) {
          const userData = oldUserSnap.data();
          await setDoc(doc(db, "users", googleUser.uid), {
            ...userData,
            uid: googleUser.uid,
            emailPersonnel: googleUser.email.toLowerCase(),
            updatedAt: new Date()
          }, { merge: true });

          if (fetchedPhoneLocal) {
            await setDoc(doc(db, "phoneIndex", `225${fetchedPhoneLocal}`), {
              ...fetchedIndexData,
              uid: googleUser.uid,
              email: googleUser.email.toLowerCase()
            }, { merge: true });
          }
        }
      } else if (existingUid === googleUser.uid) {
        await setDoc(doc(db, "users", googleUser.uid), {
          emailPersonnel: googleUser.email.toLowerCase(),
          updatedAt: new Date()
        }, { merge: true });
      }

      toast.success("Connexion Google réussie !");
      setTimeout(() => {
        navigate("/vendeur-dashboard", { replace: true });
      }, 1000);
    } catch (error) {
      console.error("Google Login Error:", error);
      toast.error("Échec de la connexion avec Google.");
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div className="premium-container">
      <ToastContainer theme="dark" position="top-center" />
      
      {/* HEADER CONSERVÉ */}
      <div className="premium-header">
        <h1>Espace Vendeur</h1>
        <p>Connexion Partenaire Mambo</p>
      </div>

      <button className="back-btn" onClick={() => navigate("/")} type="button">
        <ArrowLeft size={20} />
      </button>

      <div className="scrollable-page">
        <div className="auth-container">
          
          <div className="auth-header">
            <div className="vendeur-badge">
              <Store size={28} color="#ffffff" />
            </div>
            <h1>Connexion Partenaire</h1>
            <p>Espace Vendeur Mambo</p>
          </div>

          {/* SYSTÈME D'ONGLETS DE SÉLECTION (Schéma vs Google) */}
          <div className="auth-tabs" style={{ display: 'flex', gap: '8px', marginBottom: '20px', background: '#e2e8f0', padding: '4px', borderRadius: '16px', border: '1px solid #cbd5e1' }}>
            <button
              type="button"
              className={`tab-btn ${loginMethod === 'pattern' ? 'active' : ''}`}
              onClick={() => {
                setLoginMethod('pattern');
                setPhoneVerified(false);
                setPattern([]);
              }}
              style={{
                flex: 1,
                padding: '10px',
                borderRadius: '12px',
                border: 'none',
                background: loginMethod === 'pattern' ? '#10b981' : 'transparent',
                color: loginMethod === 'pattern' ? '#fff' : '#64748b',
                fontWeight: '700',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                fontSize: '13px',
                transition: 'all 0.2s ease'
              }}
            >
              <Shield size={16} />
              <span>Schéma</span>
            </button>
            <button
              type="button"
              className={`tab-btn ${loginMethod === 'google' ? 'active' : ''}`}
              onClick={() => {
                setLoginMethod('google');
                setPhoneVerified(false);
              }}
              style={{
                flex: 1,
                padding: '10px',
                borderRadius: '12px',
                border: 'none',
                background: loginMethod === 'google' ? '#10b981' : 'transparent',
                color: loginMethod === 'google' ? '#fff' : '#64748b',
                fontWeight: '700',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                fontSize: '13px',
                transition: 'all 0.2s ease'
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" style={{ display: 'inline-block', verticalAlign: 'middle' }}>
                <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"/>
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.95H1.2v3.15C3.16 21.32 7.23 24 12 24z"/>
                <path fill="#FBBC05" d="M5.28 14.25c-.25-.72-.38-1.49-.38-2.25s.13-1.53.38-2.25V6.6H1.2C.43 8.15 0 9.92 0 12s.43 3.85 1.2 5.4l4.08-3.15z"/>
                <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.23 0 3.16 2.68 1.2 6.6l4.08 3.15c.95-2.84 3.6-4.95 6.72-4.95z"/>
              </svg>
              <span>Google</span>
            </button>
          </div>

          {/* MODE 1 : CONNEXION PAR NUMÉRO ET SCHÉMA */}
          {loginMethod === 'pattern' && (
            <div>
              {!phoneVerified ? (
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
              ) : (
                <div className="auth-form">
                  <div className="pattern-section">
                    <div className="pattern-label">
                      <Lock size={14} /> TRACEZ VOTRE SCHÉMA
                    </div>
                    <div className="pattern-wrapper">
                      <MamboLock
                        onChange={(val) => setPattern(val)}
                        onComplete={(val) => setPattern(val)}
                        loading={loading}
                        size={210}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '10px', width: '100%', marginTop: '12px', justifyContent: 'center' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setPhoneVerified(false);
                        setPattern([]);
                      }}
                      style={{
                        padding: '12px',
                        borderRadius: '16px',
                        border: '1.5px solid #e2e8f0',
                        background: '#f8fafc',
                        color: '#64748b',
                        cursor: 'pointer'
                      }}
                    >
                      <RefreshCcw size={18} />
                    </button>

                    <button 
                      type="button" 
                      onClick={handlePatternLogin} 
                      className="submit-btn" 
                      style={{ flex: 1, marginTop: 0 }}
                      disabled={loading || pattern.length < 3}
                    >
                      {loading ? <Loader2 className="animate-spin" size={20} /> : <>VALIDER LE SCHÉMA <LogIn size={18} /></>}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* MODE 2 : CONNEXION PAR GOOGLE DIRECTE */}
          {loginMethod === 'google' && (
            <div className="auth-form">
              <button 
                type="button" 
                onClick={handleGoogleLogin} 
                className="google-auth-btn" 
                disabled={googleLoading}
              >
                {googleLoading ? (
                  <Loader2 className="animate-spin" size={20} color="#6366f1" />
                ) : (
                  <>
                    <svg width="18" height="18" viewBox="0 0 24 24">
                      <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"/>
                      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.95H1.2v3.15C3.16 21.32 7.23 24 12 24z"/>
                      <path fill="#FBBC05" d="M5.28 14.25c-.25-.72-.38-1.49-.38-2.25s.13-1.53.38-2.25V6.6H1.2C.43 8.15 0 9.92 0 12s.43 3.85 1.2 5.4l4.08-3.15z"/>
                      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.23 0 3.16 2.68 1.2 6.6l4.08 3.15c.95-2.84 3.6-4.95 6.72-4.95z"/>
                    </svg>
                    <span>SE CONNECTER AVEC GOOGLE</span>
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