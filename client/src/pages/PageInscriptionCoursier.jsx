import React, { useState, useEffect } from "react";
import { createUserWithEmailAndPassword } from "firebase/auth";
import ConsentCheckbox from "../components/ConsentCheckbox";
import { TERMS_VERSION } from "../legal/legalConfig";
import { auth, db } from "../firebase";
import { doc, setDoc, serverTimestamp } from "firebase/firestore";
import { useNavigate } from "react-router-dom";
import { Camera, Loader2, ArrowLeft, Lock, ShoppingBag } from "lucide-react";
import { toast, ToastContainer } from "react-toastify";
import MamboLock from "../components/MamboLock";
import { cleanPhone, generatePatternPassword, securePattern } from "../mamboUtils";
import "react-toastify/dist/ReactToastify.css";
import "./PageInscriptionCoursier.css";

// --- IMPORT DES LOGOS ---
import primaLogo from "../assets/prima.png";
import carrefourLogo from "../assets/carrefour.png";
import casinoLogo from "../assets/casino.png";
import socofraisLogo from "../assets/socofrais.png";
import playceLogo from "../assets/playce.png";
import jumboLogo from "../assets/jumbo.png";
import capSudLogo from "../assets/capsud.png";
import auchanLogo from "../assets/auchan.png";
import marcheGouroLogo from "../assets/marche-gouro.png";
import adjameLogo from "../assets/adjame.png";

const SUPERMARCHES = [
  { name: "Prima Center", logo: primaLogo },
  { name: "Carrefour", logo: carrefourLogo },
  { name: "Casino", logo: casinoLogo },
  { name: "Socofrais", logo: socofraisLogo },
  { name: "Playce", logo: playceLogo },
  { name: "Jumbo", logo: jumboLogo },
  { name: "Cap Sud", logo: capSudLogo },
  { name: "Auchan", logo: auchanLogo },
  { name: "Marché Gouro", logo: marcheGouroLogo },
  { name: "Black(Adjamé)", logo: adjameLogo }
];

const CLOUDINARY_PRESET = "mambo_upload";
const CLOUDINARY_CLOUD = "dh157ll3x";

const uploadToCloudinary = async (file) => {
  if (!file || !(file instanceof File) || file.size === 0) {
    throw new Error(`Fichier invalide`);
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
    try { msg = JSON.parse(responseText)?.error?.message || msg; } catch {}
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
      const isPermission = err.code === "permission-denied" || err.code === "firestore/permission-denied";
      if (isPermission && attempt < maxRetries) {
        if (auth.currentUser) await auth.currentUser.getIdToken(true);
        await new Promise(res => setTimeout(res, attempt * 1000));
      } else {
        throw err;
      }
    }
  }
};

export default function PageInscriptionCoursierPro() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [loadingStep, setLoadingStep] = useState("");
  const [formData, setFormData] = useState({
    nomComplet: "",
    telephone: "",
    choixSupermarches: []
  });
  const [files, setFiles] = useState({ photo: null });
  const [previews, setPreviews] = useState({ photo: null });
  const [pattern, setPattern] = useState([]);

  useEffect(() => { window.scrollTo(0, 0); }, []);

  const handleFileChange = (e, type) => {
    const file = e.target.files[0];
    if (!file) return;
    setFiles(prev => ({ ...prev, [type]: file }));
    setPreviews(prev => ({ ...prev, [type]: URL.createObjectURL(file) }));
  };

  const handleFinalSubmit = async (e) => {
    if (e) e.preventDefault();
    const phoneClean = cleanPhone(formData.telephone);

    if (!formData.nomComplet.trim() || formData.nomComplet.trim().length < 3) {
      return toast.error("Veuillez renseigner votre Nom et Prénoms complets.");
    }
    if (phoneClean.length !== 10) return toast.error("Numéro WhatsApp invalide (10 chiffres requis).");
    if (formData.choixSupermarches.length === 0) return toast.error("Sélectionnez au moins une zone de service.");
    if (!files.photo) return toast.error("La photo de profil est obligatoire.");
    if (pattern.length < 5) return toast.error("Schéma de sécurité trop court (5 points minimum).");
    if (!acceptTerms) return toast.error("Vous devez accepter les conditions d'utilisation et la politique de confidentialité.");

    setLoading(true);

    try {
      setLoadingStep("Téléversement de la photo de profil...");
      const photoURL = await uploadToCloudinary(files.photo);

      setLoadingStep("Création du profil professionnel...");
      const technicalEmail = `${phoneClean}@livraison-moto.firebaseapp.com`;
      const passwordTechnique = generatePatternPassword(pattern, phoneClean);
      const { user } = await createUserWithEmailAndPassword(auth, technicalEmail, passwordTechnique);

      setLoadingStep("Sécurisation des accès...");
      await user.getIdToken(true);
      await new Promise(res => setTimeout(res, 1000));

      setLoadingStep("Validation finale du compte...");
      const phoneE164 = `225${phoneClean}`;
      const payload = {
        uid: user.uid,
        nomComplet: formData.nomComplet.trim().toUpperCase(),
        telephone: phoneClean,
        phone: phoneClean,
        telephoneE164: phoneE164,
        email: technicalEmail,
        technicalEmail: technicalEmail,
        emailPersonnel: "",
        role: "coursier",
        status: "actif",
        isActive: true,
        isVerified: false,
        contactSaved: false,
        supermarches: formData.choixSupermarches,
        photoURL,
        adresse: "COCODY",
        method: "pattern",
        whatsappLid: "",
        termsVersion: TERMS_VERSION,
        termsAcceptedAt: serverTimestamp(),
        createdAt: serverTimestamp()
      };

      await setDocWithRetry(doc(db, "users", user.uid), payload);

      // Index public utilisé par LoginCoursier avant authentification (respecte uid == request.auth.uid)
      await setDocWithRetry(
        doc(db, "phoneIndex", phoneE164),
        {
          uid: user.uid,
          role: "coursier",
          email: technicalEmail,
          telephone: phoneClean,
          telephoneE164: phoneE164,
          updatedAt: serverTimestamp()
        },
        3
      );

      // Miroir optionnel compatible avec isLivreur() dans Firestore Rules
      await setDocWithRetry(
        doc(db, "coursiers", user.uid),
        {
          uid: user.uid,
          nomComplet: payload.nomComplet,
          telephone: phoneClean,
          telephoneE164: phoneE164,
          supermarches: formData.choixSupermarches,
          photoURL,
          actif: true,
          createdAt: serverTimestamp()
        },
        3
      );

      setLoadingStep("Sécurisation du schéma...");
      try {
        await securePattern(pattern, "register");
      } catch (secErr) {
        console.warn("securePattern :", secErr.message);
        toast.warning("Compte créé. Votre schéma sera sécurisé à votre première connexion.");
      }

      setLoadingStep("");
      toast.success("Votre compte Coursier Pro a été configuré !");
      setTimeout(() => navigate("/"), 2000);

    } catch (err) {
      console.error("Erreur Inscription Coursier Pro :", err.code, err.message);
      setLoadingStep("");
      if (err.code === "auth/email-already-in-use") {
        toast.error("Ce numéro WhatsApp est déjà enregistré.");
      } else if (err.code === "permission-denied") {
        toast.error("Erreur de droits Firestore. Réessayez la soumission.");
      } else {
        toast.error("Échec lors de la création. Veuillez vérifier vos fichiers.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="premium-container">
      <ToastContainer theme="dark" position="top-center" limit={1} />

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
        <h1>REJOINDRE L'ÉQUIPE <span>MAMBO</span></h1>
        <p>Inscription Coursier Partenaire</p>
      </div>

      <div className="premium-scroll-zone">
        <form onSubmit={handleFinalSubmit}>
          <section className="glass-card">
            <div className="card-header">
              <span style={{ fontSize: "12px", fontWeight: "bold" }}>IDENTITÉ</span>
            </div>

            <div className="upload-grid" style={{ gridTemplateColumns: "1fr", marginBottom: "16px" }}>
              <div className="box" onClick={() => !loading && document.getElementById("photo-pro-file").click()}>
                {previews.photo ? (
                  <img src={previews.photo} alt="Profil" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                ) : (
                  <>
                    <Camera size={22} />
                    <span style={{ fontSize: "10px", marginTop: "4px" }}>Photo Profil</span>
                  </>
                )}
                <input id="photo-pro-file" type="file" hidden accept="image/*" onChange={(e) => handleFileChange(e, "photo")} />
              </div>

            </div>

            <input
              className="pro-input"
              type="text"
              placeholder="Nom et Prénoms (ex: OBROU ALLE JOHANE DESIREE NANCY)"
              value={formData.nomComplet}
              onChange={(e) => setFormData({ ...formData, nomComplet: e.target.value.toUpperCase() })}
              required
            />

            <input
              className="pro-input"
              type="tel"
              placeholder="Téléphone WhatsApp (ex: 0700000000)"
              value={formData.telephone}
              onChange={(e) => setFormData({ ...formData, telephone: e.target.value })}
              required
            />
          </section>

          <section className="glass-card">
            <div className="card-header" style={{ justifyContent: "space-between" }}>
              <span>ZONES DE SERVICE</span>
              <span>{formData.choixSupermarches.length} SÉLECTIONNÉS</span>
            </div>
            <div className="chips-grid">
              {SUPERMARCHES.map((item) => {
                const isSelected = formData.choixSupermarches.includes(item.name);
                return (
                  <div
                    key={item.name}
                    className={`chip ${isSelected ? "active" : ""}`}
                    onClick={() => {
                      if (formData.choixSupermarches.length < 3 || isSelected) {
                        setFormData({
                          ...formData,
                          choixSupermarches: isSelected
                            ? formData.choixSupermarches.filter((x) => x !== item.name)
                            : [...formData.choixSupermarches, item.name],
                        });
                      } else {
                        toast.info("Maximum 3 zones de service recommandées.");
                      }
                    }}
                  >
                    <div className="chip-logo-wrapper">
                      {item.logo ? (
                        <img src={item.logo} alt={item.name} className="chip-logo" />
                      ) : (
                        <ShoppingBag size={14} color="#4f0991" />
                      )}
                    </div>
                    <span style={{ flex: 1, textAlign: "left", lineHeight: "1.2" }}>{item.name}</span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="glass-card">
            <div className="card-header" style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <span>
                <Lock size={12} style={{ display: "inline", marginRight: "4px" }} />
                SCHÉMA D'ACCÈS (5 points min)
              </span>
            </div>
            <div className="lock-wrap" style={{ touchAction: "none" }}>
              <MamboLock onChange={setPattern} size={200} />
            </div>
          </section>

          {loading && loadingStep && (
            <div className="loading-step-indicator">
              <Loader2 className="animate-spin" size={16} />
              <span>{loadingStep}</span>
            </div>
          )}

          <ConsentCheckbox checked={acceptTerms} onChange={setAcceptTerms} role="livreur" />

          <button
            type="submit"
            className="btn-sticky"
            disabled={loading || !acceptTerms || !formData.nomComplet || pattern.length < 5}
          >
            {loading ? <Loader2 className="animate-spin" size={20} /> : "FINALISER MON COMPTE"}
          </button>
        </form>
      </div>
    </div>
  );
}