import React, { useState } from "react";
import { auth, db } from "../firebase";
import {
  signInWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  setDoc,
} from "firebase/firestore";
import { useNavigate, Link } from "react-router-dom";
import { toast, ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import MamboLock from "../components/MamboLock";
import {
  Phone,
  Lock,
  Loader2,
  ArrowLeft,
  Shield,
  RefreshCcw,
  ChevronRight,
} from "lucide-react";
import { cleanPhone, generatePatternPassword } from "../mamboUtils";
import "./LoginLivreurSecteurs.css";

export default function LoginCoursier() {
  const navigate = useNavigate();

  const [loginMethod, setLoginMethod] = useState("pattern");
  const [telephone, setTelephone] = useState("+225");
  const [pattern, setPattern] = useState([]);
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [fetchedIndexData, setFetchedIndexData] = useState(null);
  const [fetchedPhoneLocal, setFetchedPhoneLocal] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  // --- VÉRIFICATION DU RÔLE COURSIER ---
  const verifyCoursierRole = async (user) => {
    let userDocRef = doc(db, "users", user.uid);
    let userSnap = await getDoc(userDocRef);

    if (!userSnap.exists()) {
      userDocRef = doc(db, "user", user.uid);
      userSnap = await getDoc(userDocRef);
    }

    if (!userSnap.exists()) {
      await signOut(auth);
      throw new Error("Compte inexistant. Veuillez vous inscrire.");
    }

    const userData = userSnap.data();
    if (userData.role?.toLowerCase() !== "coursier") {
      await signOut(auth);
      throw new Error("Accès refusé. Cet espace est réservé aux coursiers.");
    }
    return userData;
  };

  // --- ÉTAPE 1 : VALIDATION DU NUMÉRO ---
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
      let indexData = null;
      const indexSnap = await getDoc(doc(db, "phoneIndex", phoneE164));

      if (indexSnap.exists()) {
        indexData = indexSnap.data();
      } else {
        const usersRef = collection(db, "users");
        const q = query(
          usersRef,
          where("telephone", "in", [phoneLocal, phoneE164, `+${phoneE164}`])
        );
        const querySnapshot = await getDocs(q);
        if (!querySnapshot.empty) {
          indexData = querySnapshot.docs[0].data();
        }
      }

      if (!indexData) {
        setLoading(false);
        return toast.error("Aucun compte coursier associé à ce numéro.");
      }

      const userRole = (indexData.role || "").toLowerCase().trim();
      if (userRole !== "coursier" && userRole !== "admin") {
        setLoading(false);
        return toast.error("Accès refusé : ce numéro n'appartient pas à un compte coursier.");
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

  // --- ÉTAPE 2 : CONNEXION PAR SCHÉMA ---
  const handlePatternLogin = async (e) => {
    if (e) e.preventDefault();
    if (loading) return;

    if (pattern.length < 3) {
      return toast.error("Schéma de sécurité trop court (3 points min).");
    }

    const inputPatternString = pattern.join("-");
    if (
      fetchedIndexData?.mamboLockPattern &&
      fetchedIndexData.mamboLockPattern !== inputPatternString
    ) {
      return toast.error("Code schéma incorrect pour ce numéro.");
    }

    setLoading(true);
    try {
      const technicalEmail =
        fetchedIndexData.email ||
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

      await verifyCoursierRole(userCredential.user);
      toast.success("Connexion réussie !");
      navigate("/espace-coursier", { replace: true });
    } catch (error) {
      console.error("Standard Login Error:", error);
      if (
        error.code === "auth/wrong-password" ||
        error.code === "auth/invalid-credential"
      ) {
        toast.error("Schéma incorrect.");
      } else {
        toast.error(error.message || "Échec de la connexion.");
      }
    } finally {
      setLoading(false);
    }
  };

  // --- ÉTAPE 3 : CONNEXION GOOGLE ---
  const handleGoogleLogin = async () => {
    if (googleLoading) return;
    setGoogleLoading(true);
    const provider = new GoogleAuthProvider();

    try {
      const res = await signInWithPopup(auth, provider);
      const googleUser = res.user;
      const existingUid = fetchedIndexData?.uid;

      if (existingUid && existingUid !== googleUser.uid) {
        const oldUserDocRef = doc(db, "users", existingUid);
        const oldUserSnap = await getDoc(oldUserDocRef);

        if (oldUserSnap.exists()) {
          const userData = oldUserSnap.data();
          await setDoc(
            doc(db, "users", googleUser.uid),
            {
              ...userData,
              uid: googleUser.uid,
              email: googleUser.email.toLowerCase(),
              updatedAt: new Date(),
            },
            { merge: true }
          );

          if (fetchedPhoneLocal) {
            await setDoc(
              doc(db, "phoneIndex", `225${fetchedPhoneLocal}`),
              {
                ...fetchedIndexData,
                uid: googleUser.uid,
                email: googleUser.email.toLowerCase(),
              },
              { merge: true }
            );
          }
        }
      } else if (existingUid === googleUser.uid) {
        await setDoc(
          doc(db, "users", googleUser.uid),
          {
            email: googleUser.email.toLowerCase(),
            updatedAt: new Date(),
          },
          { merge: true }
        );
      }

      const userData = await verifyCoursierRole(googleUser);
      toast.success(`Ravi de vous revoir, ${userData.nomComplet || "Coursier"} !`);
      navigate("/espace-coursier", { replace: true });
    } catch (error) {
      console.error("Google Login Error:", error);
      toast.error(error.message || "Erreur lors de la connexion Google.");
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div className="premium-container">
      <ToastContainer theme="dark" limit={1} position="top-center" />

      {/* HEADER */}
      <div className="premium-header">
        <button
          type="button"
          className="back-btn"
          onClick={() => {
            if (window.history.length > 1) navigate(-1);
            else navigate("/");
          }}
        >
          <ArrowLeft size={20} />
        </button>
        <h1>
          ACCÈS <span>MAMBO</span> COURSIER
        </h1>
        <p>Espace Authentification Partenaire</p>
      </div>

      {/* CARTE DE CONNEXION */}
      <div className="login-card-wrapper">
        {/* ONGLETS */}
        <div
          className="auth-tabs"
          style={{
            display: "flex",
            gap: "8px",
            marginBottom: "20px",
            background: "#0f172a",
            padding: "4px",
            borderRadius: "16px",
            border: "1px solid #334155",
          }}
        >
          <button
            type="button"
            className={`tab-btn ${loginMethod === "pattern" ? "active" : ""}`}
            onClick={() => {
              setLoginMethod("pattern");
              setPhoneVerified(false);
              setPattern([]);
            }}
            style={{
              flex: 1,
              padding: "10px",
              borderRadius: "12px",
              border: "none",
              background: loginMethod === "pattern" ? "#10b981" : "transparent",
              color: loginMethod === "pattern" ? "#fff" : "#94a3b8",
              fontWeight: "700",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "6px",
              fontSize: "13px",
            }}
          >
            <Shield size={16} />
            <span>Schéma</span>
          </button>
          <button
            type="button"
            className={`tab-btn ${loginMethod === "google" ? "active" : ""}`}
            onClick={() => {
              setLoginMethod("google");
              setPhoneVerified(false);
            }}
            style={{
              flex: 1,
              padding: "10px",
              borderRadius: "12px",
              border: "none",
              background: loginMethod === "google" ? "#10b981" : "transparent",
              color: loginMethod === "google" ? "#fff" : "#94a3b8",
              fontWeight: "700",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "6px",
              fontSize: "13px",
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.95H1.2v3.15C3.16 21.32 7.23 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.25c-.25-.72-.38-1.49-.38-2.25s.13-1.53.38-2.25V6.6H1.2C.43 8.15 0 9.92 0 12s.43 3.85 1.2 5.4l4.08-3.15z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.23 0 3.16 2.68 1.2 6.6l4.08 3.15c.95-2.84 3.6-4.95 6.72-4.95z"
              />
            </svg>
            <span>Google</span>
          </button>
        </div>

        {/* MODE SCHÉMA */}
        {loginMethod === "pattern" && (
          <div>
            {!phoneVerified ? (
              <form onSubmit={handleVerifyPhone} className="login-form">
                <div className="login-input-group">
                  <Phone size={18} className="input-icon" />
                  <input
                    type="tel"
                    placeholder="Numéro WhatsApp (ex: 07xxxxxxxx)"
                    value={telephone}
                    onChange={(e) => setTelephone(e.target.value)}
                    required
                  />
                </div>
                <button
                  type="submit"
                  className="login-submit-btn"
                  disabled={loading}
                >
                  {loading ? (
                    <Loader2 className="animate-spin" size={18} />
                  ) : (
                    "CONTINUER"
                  )}
                </button>
              </form>
            ) : (
              <form onSubmit={handlePatternLogin} className="login-form">
                <div className="login-pattern-box">
                  <span className="pattern-title">
                    <Lock size={14} /> DESSINEZ VOTRE SCHÉMA DE SÉCURITÉ
                  </span>
                  <div className="pattern-canvas-holder">
                    <MamboLock onChange={(val) => setPattern(val)} size={200} />
                  </div>
                </div>
                <button
                  type="submit"
                  className="login-submit-btn"
                  disabled={loading || pattern.length < 3}
                >
                  {loading ? (
                    <Loader2 className="animate-spin" size={18} />
                  ) : (
                    "SE CONNECTER"
                  )}
                </button>
                <button
                  type="button"
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "#94a3b8",
                    fontSize: "12px",
                    fontWeight: "700",
                    marginTop: "10px",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "5px",
                    width: "100%",
                  }}
                  onClick={() => {
                    setPhoneVerified(false);
                    setPattern([]);
                  }}
                >
                  <RefreshCcw size={14} /> Changer de numéro
                </button>
              </form>
            )}
          </div>
        )}

        {/* MODE GOOGLE */}
        {loginMethod === "google" && (
          <div style={{ textAlign: "center", padding: "10px 0" }}>
            <button
              type="button"
              className="login-submit-btn"
              style={{ background: "#4285F4" }}
              onClick={handleGoogleLogin}
              disabled={googleLoading}
            >
              {googleLoading ? (
                <Loader2 className="animate-spin" size={18} />
              ) : (
                "SE CONNECTER AVEC GOOGLE"
              )}
            </button>
          </div>
        )}

        {/* LIEN INSCRIPTION */}
        <div className="login-card-footer">
          <p
            style={{
              fontSize: "12px",
              color: "#64748b",
              marginBottom: "8px",
              fontWeight: "600",
            }}
          >
            Nouveau partenaire ?
          </p>
          <Link to="/inscription-coursier" className="login-register-link">
            REJOINDRE LA FLOTTE <ChevronRight size={16} />
          </Link>
        </div>
      </div>
    </div>
  );
}