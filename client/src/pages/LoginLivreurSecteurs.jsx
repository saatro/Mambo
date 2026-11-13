import React, { useState, useMemo } from "react";
import { auth, db } from "../firebase";
import { signInWithEmailAndPassword, GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { useNavigate, Link } from "react-router-dom";
import { toast, ToastContainer } from "react-toastify";
import MamboLock from "../components/MamboLock";
import { Lock, LogIn, ChevronRight, Phone, Loader2, ArrowLeft, MapPin, Shield, RefreshCcw } from "lucide-react";
import { cleanPhone, generatePatternPassword } from "../mamboUtils";
import "./LoginLivreurSecteurs.css";

// --- ASSETS ---
import abidjanIllustration from "../assets/abidjan-illustration.jpg";
import alepeIllustration from "../assets/alepe-illustration.jpg";
import azaguieIllustration from "../assets/azaguie-illustration.jpg";
import agbovilleIllustration from "../assets/agboville-illustration.jpg";
import adzopeIllustration from "../assets/adzope-illustration.jpg";
import dabouIllustration from "../assets/dabou-illustration.jpg";
import jacquevilleIllustration from "../assets/jacqueville-illustration.jpg";

const SECTORS_LOGIN_CONFIG = {
  abidjan: { name: "Abidjan", role: "livreur", isRural: false, bg: abidjanIllustration },
  alepe: { name: "Alépé", role: "livreur-externe", isRural: true, bg: alepeIllustration },
  azaguie: { name: "Azaguié", role: "livreur-externe", isRural: true, bg: azaguieIllustration },
  agboville: { name: "Agboville", role: "livreur-externe", isRural: true, bg: agbovilleIllustration },
  adzope: { name: "Adzopé", role: "livreur-externe", isRural: true, bg: adzopeIllustration },
  dabou: { name: "Dabou", role: "livreur-externe", isRural: true, bg: dabouIllustration },
  jacqueville: { name: "Jacqueville", role: "livreur-externe", isRural: true, bg: jacquevilleIllustration }
};

export default function LoginLivreurSecteurs() {
  const navigate = useNavigate();
  const [selectedSectorKey, setSelectedSectorKey] = useState("abidjan");
  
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

  const currentSector = useMemo(() => {
    return SECTORS_LOGIN_CONFIG[selectedSectorKey] || SECTORS_LOGIN_CONFIG.abidjan;
  }, [selectedSectorKey]);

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
        return toast.error("Aucun compte associé à ce numéro de téléphone.");
      }

      const indexData = indexSnap.data();
      const userRole = (indexData.role || "").toLowerCase().trim();

      if (userRole !== currentSector.role && userRole !== "admin") {
        setLoading(false);
        return toast.error(`Accès refusé : compte non enregistré pour la zone ${currentSector.name}.`);
      }

      if (currentSector.isRural && userRole !== "admin") {
        const userZone = (indexData.sectorZone || indexData.zone || "").toLowerCase().trim();
        if (userZone !== selectedSectorKey) {
          setLoading(false);
          return toast.error(`Ce compte est enregistré pour une autre zone que ${currentSector.name}.`);
        }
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

      const userRole = (fetchedIndexData.role || "").toLowerCase().trim();
      
      setTimeout(() => {
        if (userRole === "livreur") {
          navigate("/livreur-home", { replace: true });
        } else {
          const finalZone = fetchedIndexData.sectorZone || fetchedIndexData.zone || selectedSectorKey;
          navigate(`/livreur-secteur/${finalZone}`, { replace: true });
        }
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

  // ÉTAPE 3 : Connexion Google directe avec synchronisation Firestore
  const handleGoogleLogin = async () => {
    if (googleLoading) return;
    setGoogleLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      const googleCreds = await signInWithPopup(auth, provider);
      const googleUser = googleCreds.user;
      
      const existingUid = fetchedIndexData?.uid;

      if (existingUid && existingUid !== googleUser.uid) {
        const oldUserSnap = await getDoc(doc(db, "users", existingUid));
        if (oldUserSnap.exists()) {
          const userData = oldUserSnap.data();
          await setDoc(doc(db, "users", googleUser.uid), {
            ...userData,
            uid: googleUser.uid,
            email: googleUser.email.toLowerCase(),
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
          email: googleUser.email.toLowerCase(),
          updatedAt: new Date()
        }, { merge: true });
      }

      const userRole = currentSector.role;
      toast.success("Connexion Google réussie !");
      setTimeout(() => {
        if (userRole === "livreur") {
          navigate("/livreur-home", { replace: true });
        } else {
          navigate(`/livreur-secteur/${selectedSectorKey}`, { replace: true });
        }
      }, 1000);

    } catch (error) {
      console.error("Google Login Error:", error);
      toast.error("Échec de la connexion avec Google.");
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div 
      className="login-livreur-master"
   >
       <ToastContainer theme="dark" position="top-center" />
            
            {/* HEADER CONSERVÉ */}
            <div className="premium-header">
              <h1>Espace Livreur</h1>
              <p>Connexion Partenaire Mambo</p>
            </div>
      
            <button className="back-btn" onClick={() => navigate("/")} type="button">
              <ArrowLeft size={20} />
            </button>

      <div className="login-card-wrapper">
        <div className="login-card-header">
          <h1>Mambo <span>{currentSector.name}</span></h1>
          <p>Espace Connexion Flotte Partenaire</p>
        </div>

        {/* SÉLECTEUR DE ZONE */}
        <div className="login-sector-select" style={{ marginBottom: "20px" }}>
          <MapPin size={18} className="select-icon" />
          <select 
            value={selectedSectorKey} 
            onChange={(e) => { 
              setSelectedSectorKey(e.target.value); 
              setPattern([]); 
              setPhoneVerified(false);
            }}
          >
            {Object.entries(SECTORS_LOGIN_CONFIG).map(([key, value]) => (
              <option key={key} value={key}>Zone : {value.name}</option>
            ))}
          </select>
        </div>

        {/* SYSTÈME D'ONGLETS DE SÉLECTION (Schéma vs Google) */}
        <div className="auth-tabs" style={{ display: 'flex', gap: '8px', marginBottom: '20px', padding: '4px', borderRadius: '16px' }}>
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
              background: loginMethod === 'pattern' ? '#ffffff' : 'transparent',
              color: loginMethod === 'pattern' ? '#000000' : '#94a3b8',
              fontWeight: '700',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              fontSize: '12px'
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
              color: loginMethod === 'google' ? '#ffffff' : '#000000',
              fontWeight: '700',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              fontSize: '13px'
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
              <form onSubmit={handleVerifyPhone} className="login-form" style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                <div style={{ display: "flex", alignItems: "center", background: "#1e293b", border: "1px solid #334155", borderRadius: "12px", padding: "0 14px", height: "48px", boxSizing: "border-box", width: "100%" }}>
                  <Phone size={17} style={{ color: "#94a3b8", marginRight: "10px", flexShrink: 0 }} />
                  <input 
                    type="tel" 
                    placeholder="Numéro WhatsApp (Ex: 0700000000)" 
                    value={telephone} 
                    onChange={(e) => setTelephone(e.target.value)} 
                    required 
                    style={{ width: "100%", background: "transparent", border: "none", color: "#ffffff", fontSize: "14px", fontWeight: "600", outline: "none" }}
                  />
                </div>
                <button type="submit" className="login-submit-btn" disabled={loading}>
                  {loading ? <Loader2 className="animate-spin" size={20} /> : <>CONTINUER <ChevronRight size={18} /></>}
                </button>
              </form>
            ) : (
              <div className="login-form" style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                <div className="login-pattern-box" style={{ background: "#ffffff", alignItems: "center"
                  , borderRadius: "16px", padding: "13px", display: "flex", flexDirection: "column", gap: "10px" }}>
                  <div className="pattern-title" style={{ color: "#94a3b8", fontSize: "10px", fontWeight: 700, display: "flex", alignItems: "center", gap: "6px" }}>
                    <Lock size={14} /> TRACEZ VOTRE SCHÉMA
                  </div>
                  <div className="pattern-canvas-holder" style={{ display: "flex", justifyContent: "center", touchAction: "none" }}>
                    <MamboLock
                      onChange={(val) => setPattern(val)}
                      onComplete={(val) => setPattern(val)}
                      loading={loading}
                      size={200}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setPhoneVerified(false);
                      setPattern([]);
                    }}
                    style={{
                      padding: '8px',
                      
                      borderRadius: '11px',
                      border: '1px solid #334155',
                      background: '#1e293b',
                      color: '#94a3b8',
                      cursor: 'pointer'
                    }}
                  >
                    <RefreshCcw size={18} />
                  </button>

                  <button 
                    type="button" 
                    onClick={handlePatternLogin} 
                    className="login-submit-btn" 
                    style={{
                      padding: '8px',
                      fontSize: '10px',
                      borderRadius: '11px',
                      
                      
                      
                      cursor: 'pointer'
                    }}
                    
                    disabled={loading || pattern.length < 3}
                  >
                    {loading ? <Loader2 className="animate-spin" size={17} /> : <>VALIDER LE SCHÉMA <LogIn size={16} /></>}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* MODE 2 : CONNEXION PAR GOOGLE DIRECTE */}
        {loginMethod === 'google' && (
          <div className="login-form" style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <button 
              type="button" 
              onClick={handleGoogleLogin} 
              className="login-submit-btn" 
              style={{ background: "#ffffff", color: "#0f172a", display: "flex", alignItems: "center", justifyContent: "center", gap: "10px", fontWeight: "bold" }}
              disabled={googleLoading}
            >
              {googleLoading ? (
                <Loader2 className="animate-spin" size={20} />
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

        <div className="login-card-footer">
          <Link to={`/register-livreur/${selectedSectorKey}`} className="login-register-link">
            REJOINDRE LA FLOTTE <ChevronRight size={16} />
          </Link>
        </div>
      </div>
    </div>
  );
}