import React, { useState, useEffect } from "react";
import { createUserWithEmailAndPassword } from "firebase/auth";
import { auth, db } from "../firebase";
import { doc, setDoc, serverTimestamp, collection, query, where, getDocs } from "firebase/firestore";
import { useNavigate } from "react-router-dom";
import { Camera, FileText, Loader2, Zap, ArrowLeft, Lock, ShoppingBag, CheckCircle, AlertCircle, Edit3 } from "lucide-react";
import { toast, ToastContainer } from "react-toastify";
import MamboLock from "../components/MamboLock";
import { cleanPhone, generatePatternPassword } from "../mamboUtils";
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
const BACKEND_API_URL = "https://pwa-backend-psyy.onrender.com";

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
  const [loadingStep, setLoadingStep] = useState("");
  const [formData, setFormData] = useState({ 
    nomComplet: "", 
    telephone: "", 
    choixSupermarches: [] 
  });
  const [files, setFiles] = useState({ photo: null, cni: null });
  const [previews, setPreviews] = useState({ photo: null, cni: null });
  const [pattern, setPattern] = useState([]);
  const [cniOcrFailed, setCniOcrFailed] = useState(false);

  useEffect(() => { window.scrollTo(0, 0); }, []);

  const handleFileChange = (e, type) => {
    const file = e.target.files[0];
    if (!file) return;
    setFiles(prev => ({ ...prev, [type]: file }));
    setPreviews(prev => ({ ...prev, [type]: URL.createObjectURL(file) }));
  };

  const extractDataWithGemini = async (file) => {
    try {
      setLoading(true);
      setCniOcrFailed(false);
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

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Erreur lors de l'analyse par Gemini.");
      }

      const extractedText = data.text;

      if (extractedText && extractedText.length > 3) {
        const cleanName = extractedText.replace(/^(NOM|PRENOMS|NOM ET PRENOMS)[\s:]*/gi, "").trim().toUpperCase();
        setFormData(prev => ({ ...prev, nomComplet: cleanName }));
        setCniOcrFailed(false);
        toast.success(`Nom extrait avec succès : ${cleanName}`);
      } else {
        setCniOcrFailed(true);
        toast.warn("Échec d'extraction automatique. Veuillez saisir votre Nom & Prénoms ci-dessous.");
      }
    } catch (err) {
      console.error("Erreur Gemini OCR:", err);
      setCniOcrFailed(true);
      toast.info("Analyse automatique indisponible. Saisissez votre Nom & Prénoms manuellement.");
    } finally {
      setLoading(false);
      setLoadingStep("");
    }
  };

  const handleFinalSubmit = async (e) => {
    if (e) e.preventDefault();
    const phoneClean = cleanPhone(formData.telephone);

    if (!formData.nomComplet.trim() || formData.nomComplet.trim().length < 3) {
      return toast.error("Veuillez renseigner votre Nom et Prénoms complets.");
    }
    if (phoneClean.length !== 10) return toast.error("Numéro WhatsApp invalide (10 chiffres requis).");
    if (formData.choixSupermarches.length === 0) return toast.error("Sélectionnez au moins une zone de service.");
    if (!files.photo || !files.cni) return toast.error("Photo de profil et CNI obligatoires.");
    if (pattern.length < 3) return toast.error("Schéma de sécurité trop court (3 points min).");

    setLoading(true);

    try {
      try {
        const q = query(collection(db, "users"), where("telephone", "==", phoneClean));
        const snap = await getDocs(q);
        if (!snap.empty) { 
          setLoading(false); 
          return toast.error("Ce numéro de téléphone est déjà associé à un compte."); 
        }
      } catch (readErr) {
        console.warn("Vérification doublon indisponible :", readErr.code);
      }

      setLoadingStep("Téléversement de la photo de profil...");
      const photoURL = await uploadToCloudinary(files.photo);

      setLoadingStep("Téléversement de la pièce CNI...");
      const cniURL = await uploadToCloudinary(files.cni);

      setLoadingStep("Création du profil professionnel...");
      const technicalEmail = `${phoneClean}@livraison-moto.firebaseapp.com`;
      const passwordTechnique = generatePatternPassword(pattern, phoneClean);
      const { user } = await createUserWithEmailAndPassword(auth, technicalEmail, passwordTechnique);

      setLoadingStep("Sécurisation des accès...");
      await user.getIdToken(true);
      await new Promise(res => setTimeout(res, 1000));

      setLoadingStep("Validation finale du compte...");
      const payload = {
        uid: user.uid,
        nomComplet: formData.nomComplet.trim().toUpperCase(),
        telephone: phoneClean,
        phone: phoneClean,
        telephoneE164: `225${phoneClean}`,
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
        cniURL,
        adresse: "COCODY",
        method: "pattern",
        whatsappLid: "",
        mamboLockPattern: pattern.join("-"),
        createdAt: serverTimestamp()
      };

      await setDocWithRetry(doc(db, "users", user.uid), payload);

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

            <div className="upload-grid" style={{ gridTemplateColumns: "1fr 1fr", marginBottom: "16px" }}>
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

              <div className="box" onClick={() => !loading && document.getElementById("cni-pro-file").click()}>
                {previews.cni ? (
                  <img src={previews.cni} alt="CNI" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                ) : (
                  <>
                    <FileText size={22} />
                    <span style={{ fontSize: "10px", marginTop: "4px" }}>Pièce CNI</span>
                  </>
                )}
                <input
                  id="cni-pro-file"
                  type="file"
                  hidden
                  accept="image/*"
                  onChange={async (e) => {
                    const file = e.target.files[0];
                    if (file) {
                      setFiles((prev) => ({ ...prev, cni: file }));
                      setPreviews((prev) => ({ ...prev, cni: URL.createObjectURL(file) }));
                      await extractDataWithGemini(file);
                    }
                  }}
                />
              </div>
            </div>

            {/* Notification & Champ de Saisie Manuelle du Nom */}
            {formData.nomComplet && !cniOcrFailed && (
              <div
                style={{
                  background: "rgba(16, 185, 129, 0.1)",
                  border: "1px solid #10b981",
                  borderRadius: "12px",
                  padding: "10px 14px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  color: "#10b981",
                  fontSize: "13px",
                  fontWeight: "700",
                  marginBottom: "16px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <CheckCircle size={18} />
                  <span>Nom détecté : {formData.nomComplet}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setCniOcrFailed(true)}
                  style={{ background: "transparent", border: "none", color: "#10b981", cursor: "pointer", display: "flex", alignItems: "center", gap: "4px", fontSize: "11px", fontWeight: "800" }}
                >
                  <Edit3 size={14} /> Modifier
                </button>
              </div>
            )}

            {(cniOcrFailed || (!formData.nomComplet && previews.cni)) && (
              <div style={{ marginBottom: "16px" }}>
                <div style={{ background: "rgba(245, 158, 11, 0.1)", border: "1px solid #f59e0b", borderRadius: "10px", padding: "8px 12px", display: "flex", alignItems: "center", gap: "8px", color: "#d97706", fontSize: "12px", marginBottom: "8px" }}>
                  <AlertCircle size={16} />
                  <span>Saisie manuelle du nom requise</span>
                </div>
                <input
                  className="pro-input"
                  type="text"
                  placeholder="Nom et Prénoms (ex: KOUASSI JEAN)"
                  value={formData.nomComplet}
                  onChange={(e) => setFormData({ ...formData, nomComplet: e.target.value.toUpperCase() })}
                  required
                />
              </div>
            )}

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
                        <ShoppingBag size={14} color="#64748b" />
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
              <Zap size={14} />
              <span>
                <Lock size={12} style={{ display: "inline", marginRight: "4px" }} />
                SCHÉMA D'ACCÈS (3 points min)
              </span>
            </div>
            <div className="lock-wrap" style={{ touchAction: "none" }}>
              <MamboLock onChange={setPattern} size={170} />
            </div>
          </section>

          {loading && loadingStep && (
            <div className="loading-step-indicator">
              <Loader2 className="animate-spin" size={16} />
              <span>{loadingStep}</span>
            </div>
          )}

          <button
            type="submit"
            className="btn-sticky"
            disabled={loading || !formData.nomComplet || pattern.length < 3}
          >
            {loading ? <Loader2 className="animate-spin" size={20} /> : "FINALISER MON COMPTE"}
          </button>
        </form>
      </div>
    </div>
  );
}