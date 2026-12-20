import { signInWithEmailAndPassword, signOut } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { auth, db } from "../firebase";
import { ShieldCheck, Phone, Lock, Loader2, AlertCircle } from "lucide-react";
import "./AdminLogin.css";

function normalizeDigits(value) {
  return String(value || "").replace(/\D/g, "");
}

function toCiLocal10(value) {
  let digits = normalizeDigits(value);
  if (digits.startsWith("225") && digits.length === 13) {
    digits = digits.slice(3);
  }
  if (digits.length === 9) {
    digits = "0" + digits;
  }
  return digits;
}

export default function AdminLogin() {
  const [phoneNumber, setPhoneNumber] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const failedAttemptsRef = useRef(0);
  const lockoutUntilRef = useRef(0);
  const navigate = useNavigate();

  const handleLogin = async (e) => {
    e.preventDefault();

    const now = Date.now();
    if (lockoutUntilRef.current > now) {
      const remainingSec = Math.ceil((lockoutUntilRef.current - now) / 1000);
      toast.error(`Trop de tentatives. Réessayez dans ${remainingSec}s.`);
      return;
    }

    const cleanPhoneRaw = phoneNumber.trim();
    const cleanPassword = password.trim();
    const cleanPhoneLocal = toCiLocal10(cleanPhoneRaw);

    if (!cleanPhoneLocal || cleanPhoneLocal.length !== 10 || !cleanPassword) {
      toast.warning("Veuillez saisir un numéro mobile valide et le code confidentiel.");
      return;
    }

    const adminEmail = (process.env.REACT_APP_ADMIN_EMAIL || "").trim();
    if (!adminEmail) {
      toast.error("Configuration administrateur manquante (REACT_APP_ADMIN_EMAIL).");
      return;
    }

    setLoading(true);
    try {
      const userCredential = await signInWithEmailAndPassword(
        auth,
        adminEmail,
        cleanPassword
      );
      const user = userCredential.user;

      if (!user.emailVerified) {
        await signOut(auth);
        throw new Error("Accès refusé : adresse e-mail administrateur non vérifiée.");
      }

      await user.getIdTokenResult(true);

      const adminDocRef = doc(db, "users", user.uid);
      const adminDocSnap = await getDoc(adminDocRef);

      const data = adminDocSnap.exists() ? adminDocSnap.data() : null;
      if (!data || data.role !== "admin") {
        await signOut(auth);
        throw new Error("Accès refusé : ce compte n'est pas administrateur.");
      }

      const storedPhoneLocal = toCiLocal10(data.phoneNumber || data.telephone || "");
      if (!storedPhoneLocal || storedPhoneLocal !== cleanPhoneLocal) {
        await signOut(auth);
        throw new Error("Numéro de téléphone non reconnu pour ce compte Master.");
      }

      failedAttemptsRef.current = 0;
      lockoutUntilRef.current = 0;
      toast.success("Authentification Master réussie");
      navigate("/admin-home", { replace: true });
    } catch (error) {
      console.error("Détails Erreur Auth:", error?.code || error?.message);

      failedAttemptsRef.current += 1;
      if (failedAttemptsRef.current >= 5) {
        lockoutUntilRef.current = Date.now() + 60 * 1000;
        failedAttemptsRef.current = 0;
      }

      if (
        error?.code === "auth/invalid-credential" ||
        error?.code === "auth/wrong-password" ||
        error?.code === "auth/user-not-found"
      ) {
        toast.error("Identifiants ou code confidentiel incorrects.");
      } else if (error?.code === "auth/too-many-requests") {
        toast.error("Trop de tentatives côté Firebase. Réessayez plus tard.");
      } else {
        toast.error(error?.message || "Erreur de connexion au serveur.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="admin-login-wrapper">
      <div className="admin-login-card">
        <div className="admin-header-badge">
          <ShieldCheck size={36} color="#4F46E5" />
        </div>

        <h1 className="admin-title">MAMBO MASTER</h1>
        <p className="admin-subtitle">Accès par Identifiant Mobile</p>

        <form onSubmit={handleLogin} className="admin-form">
          <div className="admin-input-group">
            <Phone size={20} className="admin-input-icon" />
            <input
              type="tel"
              placeholder="Numéro Mobile"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              className="admin-field"
              autoComplete="tel"
              required
            />
          </div>

          <div className="admin-input-group">
            <Lock size={20} className="admin-input-icon" />
            <input
              type="password"
              placeholder="Code Confidentiel"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="admin-field"
              autoComplete="current-password"
              required
            />
          </div>

          <button type="submit" disabled={loading} className="admin-submit-button">
            {loading ? (
              <div className="admin-loader-container">
                <Loader2 className="animate-spin" size={20} />
                <span>Vérification...</span>
              </div>
            ) : (
              "DÉVERROUILLER L'ACCÈS"
            )}
          </button>
        </form>

        <div className="admin-security-footer">
          <AlertCircle size={14} />
          <span>Session Master Monitorée • 2026</span>
        </div>
      </div>
    </div>
  );
}