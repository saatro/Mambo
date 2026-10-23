import React, { useState, useEffect } from "react";
import { createUserWithEmailAndPassword } from "firebase/auth";
import { auth, db } from "../firebase";
import { doc, setDoc, serverTimestamp } from "firebase/firestore";
import { useNavigate } from "react-router-dom";
import jsQR from "jsqr";
import {
  Store, Phone, MapPin,
  Image as ImageIcon, FileCheck, Navigation,
  Loader2, QrCode, Lock, ArrowLeft, Globe, Sparkles
} from "lucide-react";
import { toast, ToastContainer } from "react-toastify";
import MamboLock from "../components/MamboLock";
import CategorieDynamique from "../components/CategorieDynamique";
import {
  cleanPhone, generatePatternPassword,
  validateFileSize, authErrorMessage,
} from "../mamboUtils";
import "react-toastify/dist/ReactToastify.css";
import "./VendeurAuth.css";

const CLOUDINARY_PRESET = "mambo_upload";
const CLOUDINARY_CLOUD  = "dh157ll3x";

// URL du backend Render sécurisé
const BACKEND_API_URL = "https://pwa-backend-psyy.onrender.com";

const isProCat = (c) => {
  const s = String(c || "").toLowerCase().trim();
  const allowedProCats = ["supermarche", "supermarché", "boutique", "resto", "restaurant", "fastfood", "fast-food", "sante", "santé"];
  return allowedProCats.includes(s);
};

// Conversion d'un fichier image/document en Base64
const fileToBase64 = (file) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => {
      const base64String = reader.result.split(',')[1];
      resolve(base64String);
    };
    reader.onerror = (error) => reject(error);
  });
};

// Analyse et extraction multimodale via le serveur backend Render (gemini-3.8-flash)
const analyzeDocumentWithGemini = async (file, promptText) => {
  const base64Data = await fileToBase64(file);
  const mimeType = file.type || "image/jpeg";

  const response = await fetch(`${BACKEND_API_URL}/api/extract-cni`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      imageBase64: base64Data,
      mimeType: mimeType,
      promptText: promptText,
    }),
  });

  const data = await response.json();

  if (!response.ok || !data.success) {
    throw new Error(data.error || "Erreur de communication avec le serveur backend Mambo.");
  }

  const rawText = data.text || "";
  
  // Extraire le bloc JSON de la réponse Gemini
  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    return JSON.parse(jsonMatch[0]);
  }
  
  // Si la réponse est directement du texte brut sans JSON (fallback)
  return { text: rawText };
};

const uploadToCloudinary = async (file) => {
  if (!file || !(file instanceof File) || file.size === 0) {
    throw new Error(`Fichier invalide (reçu : ${typeof file})`);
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
      const isPermission =
        err.code === "permission-denied" || err.code === "firestore/permission-denied";
      if (isPermission && attempt < maxRetries) {
        if (auth.currentUser) await auth.currentUser.getIdToken(true);
        await new Promise((res) => setTimeout(res, attempt * 1000));
      } else {
        throw err;
      }
    }
  }
};

const FormGroup = ({ icon, children }) => (
  <div className="vendeur-input-group">
    <div className="input-icon-box">{icon}</div>
    {children}
  </div>
);

const UploadCard = ({ id, preview, label, icon, onChange }) => (
  <div className="vendeur-upload-item">
    <input type="file" id={id} hidden onChange={onChange} accept="image/*,.pdf" />
    <label htmlFor={id} className={`vendeur-drop-zone ${preview ? "active" : ""}`}>
      {preview
        ? <img src={preview} alt="Preview" />
        : <div className="placeholder-content">{icon}<span>{label}</span></div>}
    </label>
  </div>
);

export default function VendeurSignup() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState("");
  const [locating, setLocating] = useState(false);
  
  // États d'extraction & validation IA Gemini
  const [isExtractingId, setIsExtractingId] = useState(false);
  const [isExtractingRccm, setIsExtractingRccm] = useState(false);
  const [extractedRccmInfo, setExtractedRccmInfo] = useState({ raisonSociale: "", rccmNumber: "" });

  const [pattern, setPattern] = useState([]);
  const [categorie, setCategorie] = useState("boutique");
  const [shopImages, setShopImages] = useState([]);

  const [form, setForm] = useState(() => {
    const saved = sessionStorage.getItem("vendeur_signup_draft");
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {}
    }
    return {
      nomComplet: "",
      nomBoutique: "",
      enseigne: "",
      telephone: "",
      adresse: "",
      waveMerchantUrl: "",
      zoneGeographique: "Abidjan",
      lat: null,
      lng: null,
    };
  });

  const [files, setFiles] = useState({
    logo: null,
    cni: null,
    waveQr: null,
    rccmDoc: null,
  });
  
  const [previews, setPreviews] = useState({
    logo: null,
    cni: null,
    waveQr: null,
    rccmDoc: null,
  });

  useEffect(() => {
    sessionStorage.setItem("vendeur_signup_draft", JSON.stringify(form));
  }, [form]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const handleFileChange = async (e, type) => {
    const file = e.target.files[0];
    if (!file) return;
    const err = validateFileSize(file);
    if (err) return toast.error(err);
    
    setFiles((p) => ({ ...p, [type]: file }));
    const previewUrl = URL.createObjectURL(file);
    setPreviews((p) => ({ ...p, [type]: previewUrl }));

    // 1. VALIDATION ET EXTRACTION DE LA CNI OU PASSEPORT VIA GEMINI (BACKEND)
    if (type === "cni") {
      setIsExtractingId(true);
      toast.info("Vérification sécurisée de la pièce d'identité...");
      try {
        const prompt = `Analyse cette image. Est-ce une Carte Nationale d'Identité (CNI) ou un Passeport officiel valide ? 
        Si c'est un écrit manuscrit sur un bout de papier ou un document non officiel, indique isOfficialId: false.
        Réponds STRICTEMENT sous la forme d'un objet JSON :
        {
          "isOfficialId": true ou false,
          "nom": "nom de famille si trouvé",
          "prenom": "prénom(s) si trouvé(s)"
        }`;

        const result = await analyzeDocumentWithGemini(file, prompt);
        
        // Bloquer et rejeter si ce n'est pas une pièce d'identité officielle
        if (result.isOfficialId === false) {
          setFiles((p) => ({ ...p, cni: null }));
          setPreviews((p) => ({ ...p, cni: null }));
          setForm((prev) => ({ ...prev, nomComplet: "" }));
          toast.error("Document rejeté : Veuillez fournir une CNI ou un Passeport officiel valide.");
          setIsExtractingId(false);
          return;
        }

        const nomCompletExtrait = `${result.nom || ''} ${result.prenom || ''}`.trim().toUpperCase() || (result.text || "").trim().toUpperCase();
        
        if (nomCompletExtrait && nomCompletExtrait.length > 2) {
          setForm((prev) => ({
            ...prev,
            nomComplet: nomCompletExtrait,
          }));
          toast.success(`Pièce validée et nom extrait avec succès : ${nomCompletExtrait}`);
        } else {
          toast.warn("Pièce identifiée, mais impossible de lire clairement le nom. Assurez-vous que l'image soit nette.");
        }
      } catch (err) {
        console.error("Erreur de validation CNI:", err);
        setFiles((p) => ({ ...p, cni: null }));
        setPreviews((p) => ({ ...p, cni: null }));
        toast.error(err.message || "Échec de l'analyse de la pièce d'identité.");
      } finally {
        setIsExtractingId(false);
      }
    }

    // 2. EXTRACTION DE LA RAISON SOCIALE ET DU RCCM VIA GEMINI (BACKEND)
    if (type === "rccmDoc") {
      setIsExtractingRccm(true);
      toast.info("Extraction des informations du document RCCM...");
      try {
        const prompt = `Analyse ce document officiel RCCM. Extrais la raison sociale et le numéro RCCM.
        Réponds STRICTEMENT sous la forme d'un objet JSON :
        {
          "isValidRccm": true ou false,
          "raisonSociale": "raison sociale exacte si trouvée",
          "rccmNumber": "numéro RCCM exact si trouvé"
        }`;

        const result = await analyzeDocumentWithGemini(file, prompt);
        
        if (result.isValidRccm || result.rccmNumber) {
          setExtractedRccmInfo({
            raisonSociale: (result.raisonSociale || "").toUpperCase(),
            rccmNumber: (result.rccmNumber || "").toUpperCase(),
          });
          toast.success("Informations légales RCCM extraites avec succès !");
        } else {
          toast.warn("Impossible de détecter le numéro RCCM sur le document.");
        }
      } catch (err) {
        console.error("Erreur d'extraction RCCM:", err);
        toast.error(err.message || "Échec de l'analyse du document RCCM.");
      } finally {
        setIsExtractingRccm(false);
      }
    }

    // 3. EXTRACTION DU QR WAVE (jsQR)
    if (type === "waveQr") {
      const img = new Image();
      img.src = previewUrl;
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d");
          
          let width = img.width;
          let height = img.height;
          const MAX_DIMENSION = 800;
          if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
            if (width > height) {
              height = Math.round((height * MAX_DIMENSION) / width);
              width = MAX_DIMENSION;
            } else {
              width = Math.round((width * MAX_DIMENSION) / height);
              height = MAX_DIMENSION;
            }
          }

          canvas.width = width;
          canvas.height = height;
          ctx.drawImage(img, 0, 0, width, height);
          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          
          const code = jsQR(imgData.data, imgData.width, imgData.height, {
            inversionAttempts: "attemptBoth",
          });

          if (code && code.data) {
            const rawValue = code.data.trim();
            let formattedUrl = rawValue;
            if (formattedUrl.startsWith("M_")) {
              formattedUrl = `https://pay.wave.com/m/${formattedUrl}/c/ci/`;
            } else if (!formattedUrl.startsWith("http") && (formattedUrl.includes("pay.wave.com") || formattedUrl.includes("M_ci_"))) {
              formattedUrl = `https://${formattedUrl}`;
            }
            setForm((prev) => ({ ...prev, waveMerchantUrl: formattedUrl }));
            toast.success("Lien Wave Marchand extrait automatiquement !");
          } else {
            toast.warn("QR code non détecté automatiquement, mais le fichier est pris en compte.");
          }
        } catch (err) {
          console.error("Erreur de lecture QR code avec jsQR :", err);
        }
      };
    }
  };

  const handleGetLocation = () => {
    if (!navigator.geolocation) return toast.error("GPS non supporté");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((p) => ({
          ...p,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        }));
        setLocating(false);
        toast.success("GPS OK !");
      },
      () => {
        setLocating(false);
        toast.error("Activez votre GPS.");
      },
      { enableHighAccuracy: true }
    );
  };

  const handleSignup = async (e) => {
    e.preventDefault();
    const phone = cleanPhone(form.telephone);
    
    let waveMerchantClean = form.waveMerchantUrl ? form.waveMerchantUrl.trim() : "";
    if (waveMerchantClean.toLowerCase().startsWith("m_")) {
      waveMerchantClean = `https://pay.wave.com/m/${waveMerchantClean}/c/ci/`;
    }

    const isRuralZone = form.zoneGeographique && form.zoneGeographique !== "Abidjan";
    const proMode = isProCat(categorie) && !isRuralZone;

    if (!files.cni)
      return toast.error("Veuillez joindre une Pièce d'Identité valide (CNI / Passeport).");
    if (!form.nomComplet.trim())
      return toast.error("L'extraction du nom a échoué. Veuillez joindre une CNI ou un Passeport lisible.");
    if (phone.length !== 10)
      return toast.error("Numéro WhatsApp invalide (10 chiffres requis).");
    if (pattern.length < 3)
      return toast.error("Schéma de sécurité trop court (3 points min).");
    if (!form.lat) return toast.error("Position GPS requise.");
    if (!files.waveQr)
      return toast.error("QR Wave obligatoire.");

    const legalDocsProvided = !!(proMode && files.rccmDoc && extractedRccmInfo.rccmNumber);
    const shopFiles = shopImages
      .map((item) => item?.file)
      .filter((f) => f instanceof File && f.size > 0);

    if (shopFiles.length === 0) {
      return toast.error("Ajoutez la photo de votre commerce.");
    }

    setLoading(true);

    try {
      setLoadingStep("Téléversement de la photo du commerce...");
      const shopURLs = await Promise.all(shopFiles.map((f) => uploadToCloudinary(f)));

      setLoadingStep("Téléversement des documents officiels...");
      const logoURL = files.logo ? await uploadToCloudinary(files.logo) : "";
      const cniURL = await uploadToCloudinary(files.cni);
      const waveQrURL = await uploadToCloudinary(files.waveQr);
      const rccmDocURL = (proMode && files.rccmDoc) ? await uploadToCloudinary(files.rccmDoc) : "";

      setLoadingStep("Création du compte...");
      const emailTechnique = `${phone}@livraison-moto.firebaseapp.com`;
      const motDePasse = generatePatternPassword(pattern, phone);
      const { user } = await createUserWithEmailAndPassword(
        auth,
        emailTechnique,
        motDePasse
      );

      setLoadingStep("Sécurisation du compte...");
      await user.getIdToken(true);
      await new Promise((res) => setTimeout(res, 1000));

      setLoadingStep("Enregistrement de la boutique...");

      const isAutoVerified = !legalDocsProvided;

      const payload = {
        uid: user.uid,
        nomComplet: form.nomComplet.toUpperCase().trim(),
        nomBoutique: form.nomBoutique.trim(),
        enseigne: form.enseigne.trim() || form.nomBoutique.trim(),
        telephone: phone,
        whatsappLid: "",
        email: emailTechnique,
        emailPersonnel: `${phone}@mambo.ci`,
        adresse: form.adresse.trim(),
        
        waveMerchantUrl: waveMerchantClean,
        waveMerchant: waveMerchantClean,
        waveLink: waveMerchantClean,

        zoneGeographique: form.zoneGeographique || "Abidjan",
        isRuralZone,
        geoloc: { lat: form.lat, lng: form.lng },
        categorie,
        shopPhotos: shopURLs,
        photoURL: logoURL,
        cniURL,
        waveQrURL,
        role: "vendeur",
        isActive: true,

        isVerified: isAutoVerified,
        pendingAdminReview: !isAutoVerified,
        verificationStatus: legalDocsProvided ? "pending_rccm_and_cni" : "verified_standard",
        legalCertified: legalDocsProvided,
        
        solde: 0,
        method: "pattern",
        mamboLockPattern: pattern.join("-"),
        createdAt: serverTimestamp(),
        cniVerifiedAt: serverTimestamp(),

        ...(extractedRccmInfo.raisonSociale && {
          raisonSociale: extractedRccmInfo.raisonSociale.toUpperCase(),
        }),
        ...(extractedRccmInfo.rccmNumber && {
          rccmNumber: extractedRccmInfo.rccmNumber.toUpperCase(),
        }),
        ...(rccmDocURL && { rccmDocURL }),
      };

      // 1. Enregistrement du profil dans Firestore 'users'
      await setDocWithRetry(doc(db, "users", user.uid), payload);

      // 2. CRÉATION INDISPENSABLE DU phoneIndex POUR LA CONNEXION VendeurLogin
      setLoadingStep("Finalisation de l'index de sécurité...");
      const phoneE164 = `225${phone}`;
      await setDocWithRetry(doc(db, "phoneIndex", phoneE164), {
        uid: user.uid,
        telephone: phone,
        role: "vendeur",
        mamboLockPattern: pattern.join("-"),
        email: emailTechnique,
        nomBoutique: form.nomBoutique.trim()
      });

      sessionStorage.removeItem("vendeur_signup_draft");

      setLoadingStep("");
      toast.success(
        legalDocsProvided
          ? "Inscription OK. Compte en attente de validation RCCM par l'administration."
          : "Inscription réussie ! Votre boutique est immédiatement active."
      );
      setTimeout(() => navigate("/vendeur-dashboard"), 2200);
    } catch (err) {
      console.error("Erreur inscription vendeur :", err);
      setLoadingStep("");
      if (err.code === "auth/email-already-in-use") {
        toast.error("Ce numéro de téléphone est déjà enregistré.");
      } else if (err.code === "permission-denied") {
        toast.error("Erreur d'autorisation base de données. Réessayez.");
      } else {
        toast.error(
          err.message ||
            authErrorMessage(err.code) ||
            "Erreur lors de l'inscription."
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const isRuralZoneSelected = form.zoneGeographique && form.zoneGeographique !== "Abidjan";
  const proModeActive = isProCat(categorie) && !isRuralZoneSelected;

  return (
    <div className="premium-container">
      <ToastContainer theme="dark" position="top-center" limit={1} />
      <div className="premium-header" style={{ marginBottom: "15px", width: "100%" }}>
        <header className="vendeur-header">
          
          <h1>Devenir Vendeur</h1>
          <p>Inscription sécurisée MAMBO</p>
        </header>
      </div>
      <button
        onClick={() => navigate(-1)}
        className="back-btn"
        type="button"
      >
        <ArrowLeft size={20} />
      </button>

      <div className="vendeur-scroll-box">
        

        <form onSubmit={handleSignup} className="vendeur-form-grid">
          
          {/* 1. TÉLÉVERSEMENT DE LA CNI OU PASSEPORT AVEC VERIFICATION STRICTE VIA BACKEND */}
          <div className="vendeur-full-span">
            <div className="section-title-premium">1. PIÈCE D'IDENTITÉ (CNI / PASSEPORT)</div>
            <p className="cni-hint">Joignez votre CNI ou Passeport officiel : l'IA rejette automatiquement les faux documents et extrait votre nom.</p>
            
            <div style={{ display: "flex", justifyContent: "center", marginBottom: "15px" }}>
              <div style={{ width: "100%", maxWidth: "260px" }}>
                <UploadCard
                  id="c"
                  label="Pièce CNI / Passeport"
                  icon={<FileCheck size={24} />}
                  preview={previews.cni}
                  onChange={(e) => handleFileChange(e, "cni")}
                />
              </div>
            </div>

            {isExtractingId && (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", marginBottom: "15px", fontSize: "12px", color: "#6366f1", fontWeight: "bold" }}>
                <Sparkles size={16} className="animate-spin" /> Contrôle d'authenticité par Gemini AI...
              </div>
            )}

            {form.nomComplet && (
              <div style={{ background: "#f0fdf4", border: "1px solid #10b981", borderRadius: "12px", padding: "10px 14px", textAlign: "center", fontSize: "12px", color: "#065f46", fontWeight: "bold" }}>
                ✓ Pièce officielle validée : {form.nomComplet}
              </div>
            )}
          </div>

          <div className="vendeur-full-span">
            <div className="section-title-premium">ZONE GÉOGRAPHIQUE</div>
            <FormGroup icon={<Globe size={18} />}>
              <select
                value={form.zoneGeographique}
                onChange={(e) => setForm({ ...form, zoneGeographique: e.target.value })}
                style={{ width: "100%", border: "none", background: "transparent", padding: "14px 0", fontWeight: "600", fontSize: "14px", color: "#1e293b", outline: "none" }}
              >
                <option value="Abidjan">Abidjan (Urbain - Soumis aux règles standard)</option>
                <option value="Alépé">Alépé (Zone rurale - Procédure allégée)</option>
                <option value="Grand-Bassam">Grand-Bassam (Zone externe - Procédure allégée)</option>
                <option value="Bingerville">Bingerville / Périphérie</option>
                <option value="Dabou">Dabou (Zone rurale - Procédure allégée)</option>
                <option value="Autre">Autre localité / Hors Abidjan</option>
              </select>
            </FormGroup>

            {isRuralZoneSelected && (
              <div style={{ background: "#f0fdf4", border: "1px solid #10b981", borderRadius: "12px", padding: "10px 14px", marginTop: "8px", fontSize: "11px", color: "#065f46", fontWeight: "600" }}>
                🌾 <strong>Zone rurale / Allégée :</strong> Aucune formalité RCCM lourde n&apos;est exigée pour le petit commerce local.
              </div>
            )}
          </div>

          <div className="vendeur-column">
            <div className="section-title-premium">TYPE DE COMMERCE</div>
            <CategorieDynamique
              mode="selection"
              categorie={categorie}
              onSelect={(id) => {
                setCategorie(id);
                setShopImages([]);
              }}
            />

            <div className="section-title-premium">PHOTO DU COMMERCE</div>
            <CategorieDynamique
              mode="photos-only"
              categorie={categorie}
              images={shopImages}
              setImages={setShopImages}
              maxPhotos={1}
            />

            <div className="section-title-premium">INFORMATIONS DE LA BOUTIQUE</div>

            <FormGroup icon={<Store size={18} />}>
              <input
                type="text"
                placeholder="Nom de la boutique"
                value={form.nomBoutique}
                onChange={(e) =>
                  setForm({ ...form, nomBoutique: e.target.value })
                }
                required
              />
            </FormGroup>
            
            <FormGroup icon={<Phone size={18} />}>
              <input
                type="tel"
                placeholder="Numéro whatsapp (Ex: 0707070707)"
                value={form.telephone}
                onChange={(e) =>
                  setForm({ ...form, telephone: e.target.value })
                }
                required
              />
            </FormGroup>

            <div className="vendeur-row-gps">
              <FormGroup icon={<MapPin size={18} />}>
                <input
                  type="text"
                  placeholder="Adresse physique précise"
                  value={form.adresse}
                  onChange={(e) =>
                    setForm({ ...form, adresse: e.target.value })
                  }
                  required
                />
              </FormGroup>
              <button
                type="button"
                onClick={handleGetLocation}
                className={`vendeur-gps-btn ${form.lat ? "done" : ""}`}
              >
                {locating ? (
                  <Loader2 className="animate-spin" size={20} />
                ) : (
                  <Navigation size={20} />
                )}
              </button>
            </div>
          </div>

          <div className="vendeur-column">
            <div className="section-title-premium">DOCUMENTS COMPLÉMENTAIRES</div>
            <div className="vendeur-grid-uploads">
              <UploadCard
                id="l"
                label="Logo"
                icon={<ImageIcon />}
                preview={previews.logo}
                onChange={(e) => handleFileChange(e, "logo")}
              />
              <UploadCard
                id="q"
                label="Wave QR"
                icon={<QrCode color="#1c93e4" />}
                preview={previews.waveQr}
                onChange={(e) => handleFileChange(e, "waveQr")}
              />
            </div>
            <p className="cni-hint">
              Téléchargez votre QR Code Wave (extraction automatique du lien de paiement en arrière-plan).
            </p>

            {proModeActive && (
              <>
                <div className="section-title-premium">
                  DOCUMENT LÉGAL (RCCM - ABIDJAN)
                </div>
                <p className="legal-intro">
                  Téléchargez votre document RCCM : Gemini AI lira automatiquement la Raison Sociale et le N° RCCM.
                </p>

                <div className="vendeur-grid-uploads" style={{ gridTemplateColumns: "1fr", marginTop: "10px" }}>
                  <UploadCard
                    id="rccmDoc"
                    label="Uploader le document RCCM officiel"
                    icon={<FileCheck color="#10b981" size={24} />}
                    preview={previews.rccmDoc}
                    onChange={(e) => handleFileChange(e, "rccmDoc")}
                  />
                </div>

                {isExtractingRccm && (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", margin: "10px 0", fontSize: "11px", color: "#6366f1", fontWeight: "bold" }}>
                    <Sparkles size={14} className="animate-spin" /> Extraction Gemini AI du RCCM...
                  </div>
                )}

                {extractedRccmInfo.rccmNumber && (
                  <div style={{ background: "#f0fdf4", border: "1px solid #10b981", borderRadius: "12px", padding: "10px 14px", marginTop: "10px", fontSize: "11px", color: "#065f46" }}>
                    ✨ <strong>Raison Sociale :</strong> {extractedRccmInfo.raisonSociale}<br />
                    ✨ <strong>N° RCCM :</strong> {extractedRccmInfo.rccmNumber}
                  </div>
                )}
              </>
            )}

            <div className="pattern-security-box">
              <div className="pattern-header">
                <Lock size={13} /> DÉFINISSEZ VOTRE SCHÉMA D&apos;ACCÈS
              </div>
              <div className="lock-wrapper">
                <MamboLock onChange={(val) => setPattern(val)} size={200} />
              </div>
            </div>
          </div>

          <div className="vendeur-full-span">
            {loading && loadingStep && (
              <div className="loading-step-indicator">
                <Loader2 className="animate-spin" size={16} />
                <span>{loadingStep}</span>
              </div>
            )}

            <button
              type="submit"
              className="vendeur-btn-main"
              disabled={loading || pattern.length < 3 || !files.cni || !form.nomComplet}
            >
              {loading ? (
                <Loader2 className="animate-spin" size={22} />
              ) : (
                "VALIDER MON INSCRIPTION"
              )}
            </button>
          </div>

        </form>
      </div>

      <style>{`
        .vendeur-page-container { height: 100vh; background: #0f172a; display: flex; justify-content: center; align-items: center; padding: 15px; overflow: hidden; position: relative; }
        
        .vendeur-scroll-box { width: 100%; max-width: 480px; background: white; border-radius: 30px; padding: 25px; overflow-y: auto; max-height: 92vh; box-shadow: 0 20px 50px rgba(0,0,0,0.3); }
        
        @media (min-width: 850px) {
          .vendeur-scroll-box { max-width: 950px; padding: 35px; }
        }

        .vendeur-header { text-align: center; margin-bottom: 20px; }
        .vendeur-header h1 { font-size: 20px; font-weight: 700; color: #ffffff; margin: 10px 0 2px; }
        .vendeur-header p { font-size: 11px; font-weight: 700; color: #10b981; letter-spacing: 1px; }
        
        .vendeur-form-grid { display: flex; flex-direction: column; gap: 15px; }
        @media (min-width: 850px) {
          .vendeur-form-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 30px;
          }
          .vendeur-full-span {
            grid-column: span 2;
          }
        }

        .section-title-premium { font-size: 11px; font-weight: 800; color: #94a3b8; margin: 20px 0 10px; letter-spacing: 1px; text-transform: uppercase; }
        .cni-hint { font-size: 11px; color: #64748b; margin: -8px 0 12px; line-height: 1.35; }
        .legal-intro { font-size: 11px; color: #64748b; margin-bottom: 12px; line-height: 1.4; }
        
        .vendeur-grid-uploads { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-bottom: 20px; }
        .vendeur-drop-zone { height: 90px; background: #f1f5f9; border: 2px dashed #cbd5e1; border-radius: 16px; display: flex; align-items: center; justify-content: center; overflow: hidden; cursor: pointer; transition: 0.3s; }
        .vendeur-drop-zone.active { border-color: #10b981; background: #f0fdf4; border-style: solid; }
        .placeholder-content { display: flex; flex-direction: column; align-items: center; color: #94a3b8; gap: 4px; }
        .placeholder-content span { font-size: 10px; font-weight: 800; text-transform: uppercase; text-align: center; padding: 0 4px; }
        .vendeur-drop-zone img { width: 100%; height: 100%; object-fit: cover; }
        
        .vendeur-input-group { background: #f8fafc; border: 1.5px solid #e2e8f0; border-radius: 14px; display: flex; align-items: center; padding: 0 5px; margin-bottom: 10px; }
        .input-icon-box { color: #94a3b8; margin-right: 12px; display: flex; }
        .vendeur-input-group input { width: 100%; border: none; background: transparent; padding: 14px 0; font-weight: 600; font-size: 14px; color: #1e293b; outline: none; }
        
        .vendeur-row-gps { display: flex; gap: 10px; }
        .vendeur-gps-btn { width: 55px; height: 50px; background: #f1f5f9; border: none; border-radius: 14px; display: flex; align-items: center; justify-content: center; color: #64748b; cursor: pointer; flex-shrink: 0; }
        .vendeur-gps-btn.done { background: #10b981; color: white; }
        
        .pattern-security-box { background: #f8fafc; border-radius: 25px; padding: 10px; text-align: center; margin: 15px 0; border: 1.5px solid #e2e8f0; }
        .pattern-header { font-size: 11px; font-weight: 800; color: #64748b; margin-bottom: 15px; display: flex; align-items: center; justify-content: center; gap: 6px; }
        .lock-wrapper { background: white; border-radius: 20px; padding: 10px; box-shadow: 0 5px 15px rgba(0,0,0,0.05); touch-action: none; display: flex; justify-content: center; }
        
        .loading-step-indicator { display: flex; align-items: center; justify-content: center; gap: 8px; background: #f0fdf4; border: 1px solid #10b981; border-radius: 12px; padding: 10px 14px; margin-bottom: 12px; font-size: 12px; font-weight: 700; color: #10b981; }
        .vendeur-btn-main { width: 100%; padding: 18px; background: #10b981; color: white; border: none; border-radius: 18px; font-size: 16px; font-weight: 900; cursor: pointer; }
        .vendeur-btn-main:disabled { background: #cbd5e1; cursor: not-allowed; }
        
        .animate-spin { animation: spin 1s linear infinite; }
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        
        @media (max-width: 500px) { 
          .vendeur-back-btn { top: 15px; left: 15px; width: 38px; height: 38px; } 
        }
      `}</style>
    </div>
  );
}