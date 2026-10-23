import React, { useState, useEffect } from "react";
import { createUserWithEmailAndPassword } from "firebase/auth";
import {
  doc,
  serverTimestamp,
  setDoc,
  collection,
  query,
  where,
  getDocs,
} from "firebase/firestore";
import { ArrowLeft, Loader2, Upload, Lock, CheckCircle } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { toast, ToastContainer } from "react-toastify";
import { auth, db } from "../firebase";
import WelcomeModal from "./WelcomeModal";
import MamboLock from "../components/MamboLock";
import { cleanPhone, generatePatternPassword } from "../mamboUtils";
import "./InscriptionLivreurSecteurs.css";

// --- ASSETS ---
import motoChapImg from "../assets/moto-chap.png";
import vtcConfortImg from "../assets/vtc-confort.png";
import taxiCompteurImg from "../assets/car-taxiCompteur.png";
import taxiEcoImg from "../assets/taxi-eco.png";
import carSuvImg from "../assets/car-suv.png";
import taxiConfortImg from "../assets/taxi-confort.png";
import motoDefaultImg from "../assets/moto.png";
import vtcDefaultImg from "../assets/vtc.png";
import saloniImg from "../assets/saloni.png";
import antaraImg from "../assets/antara.png";

const CLOUDINARY_PRESET = "mambo_upload";
const CLOUDINARY_CLOUD = "dh157ll3x";

const fileToBase64 = (file) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = (error) => reject(error);
  });
};

const uploadToCloudinary = async (file) => {
  if (!file || !(file instanceof File) || file.size === 0)
    throw new Error("Fichier invalide.");
  if (file.size > 8 * 1024 * 1024)
    throw new Error(`"${file.name}" dépasse 8 Mo.`);
  const allowedTypes = [
    "image/jpeg",
    "image/png",
    "image/webp",
    "application/pdf",
  ];
  if (!allowedTypes.includes(file.type)) {
    throw new Error("Format non autorisé (JPG, PNG, PDF).");
  }
  const formData = new FormData();
  formData.append("file", file);
  formData.append("upload_preset", CLOUDINARY_PRESET);
  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD}/image/upload`,
    { method: "POST", body: formData }
  );
  if (!res.ok) throw new Error("Échec du téléversement.");
  const data = await res.json();
  return data.secure_url;
};

const setDocWithRetry = async (ref, payload, maxRetries = 5) => {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      await setDoc(ref, payload);
      return;
    } catch (err) {
      const isPermission =
        err.code === "permission-denied" ||
        err.code === "firestore/permission-denied";
      if (isPermission && attempt < maxRetries) {
        if (auth.currentUser) await auth.currentUser.getIdToken(true);
        await new Promise((res) => setTimeout(res, attempt * 1000));
      } else {
        throw err;
      }
    }
  }
};

const SECTEURS_CONFIG = {
  abidjan: {
    name: "Abidjan",
    role: "livreur",
    isRural: false,
    vehicles: [
      { id: "moto", label: "Moto", img: motoChapImg },
      { id: "vtc", label: "Cargo", img: vtcConfortImg },
      { id: "taxi", label: "Tricycle", img: taxiCompteurImg },
      { id: "pieton", label: "Piéton", img: taxiEcoImg },
      { id: "camion", label: "Camion", img: carSuvImg },
      { id: "bicyclette", label: "Bicyclette", img: taxiConfortImg },
    ],
  },
  default: {
    name: "Zone Partenaire",
    role: "livreur-externe",
    isRural: true,
    vehicles: [
      { id: "moto", label: "Moto Rurale", img: motoDefaultImg },
      { id: "vtc", label: "Cargo", img: vtcDefaultImg },
      { id: "saloni", label: "Saloni (Tricycle)", img: saloniImg },
      { id: "antara", label: "Camion Antara", img: antaraImg },
    ],
  },
};

const MARQUES = {
  moto: ["KTM", "SUZUKI", "YAMAHA", "HAOJUE", "APACHE", "KAWASAKI", "BAJAJ", "AUTRE"],
  vtc: ["TOYOTA", "SUZUKI", "HYUNDAI", "KIA", "MAZDA", "NISSAN", "MERCEDES", "AUTRE"],
  taxi: ["DAYANG", "ALBATROS", "HAOJUE", "LIFAN", "SANYA", "AUTRE"],
  pieton: ["PIÉTON", "MESSAGER", "AUTRE"],
  camion: ["MITSUBISHI", "ISUZU", "MERCEDES BENZ", "IVECO", "AUTRE"],
  bicyclette: ["BICYCLETTE", "VÉLO ÉLECTRIQUE", "AUTRE"],
  saloni: ["ALBATROS", "KAWASAKI", "SANYA", "HAOJUE", "AUTRE"],
  antara: ["MITSUBISHI", "ISUZU", "TOYOTA DINA", "HYUNDAI HD", "AUTRE"],
};

export default function InscriptionLivreurSecteurs() {
  const navigate = useNavigate();
  const { zone } = useParams();
  const zoneKey =
    zone && SECTEURS_CONFIG[zone.toLowerCase()]
      ? zone.toLowerCase()
      : "default";
  const config = SECTEURS_CONFIG[zoneKey];

  const [nomCompletExtrait, setNomCompletExtrait] = useState("");
  const [telephone, setTelephone] = useState("");
  const [plaque, setPlaque] = useState("");
  const [typeVehicule, setTypeVehicule] = useState(config.vehicles[0].id);
  const [marqueVehicule, setMarqueVehicule] = useState("");
  const [pattern, setPattern] = useState([]);
  const [contrat, setContrat] = useState(false);
  const [idExtracted, setIdExtracted] = useState(false);
  const [ocrFailed, setOcrFailed] = useState(false);

  const [files, setFiles] = useState({
    pfp: null,
    engin: null,
    cni: null,
    permis: null,
  });

  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState("");
  const [isExtractingId, setIsExtractingId] = useState(false);
  const [showWelcome, setShowWelcome] = useState(false);

  useEffect(() => {
    setTypeVehicule(config.vehicles[0].id);
    setMarqueVehicule("");
    window.scrollTo(0, 0);
  }, [zoneKey, config.vehicles]);

  const extractDataWithGemini = async (file) => {
    try {
      setIsExtractingId(true);
      setOcrFailed(false);
      toast.info("Analyse de la CNI en cours...");

      const base64Data = await fileToBase64(file);
      const API_URL = "https://pwa-backend-psyy.onrender.com";
      const response = await fetch(`${API_URL}/api/extract-cni`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: base64Data,
          mimeType: file.type || "image/jpeg",
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Erreur analyse CNI.");
      }

      const extractedText = data.text;
      if (extractedText && extractedText.length > 3) {
        const cleanName = extractedText
          .replace(/^(NOM|PRENOMS|NOM ET PRENOMS)[\s:]*/gi, "")
          .trim()
          .toUpperCase();
        setNomCompletExtrait(cleanName);
        setIdExtracted(true);
        setOcrFailed(false);
        toast.success(`Nom extrait : ${cleanName}`);
      } else {
        setOcrFailed(true);
        setIdExtracted(false);
        toast.warn("Lecture difficile. Saisissez votre nom manuellement.");
      }
    } catch (err) {
      console.error("Erreur Gemini OCR:", err);
      setOcrFailed(true);
      setIdExtracted(false);
      toast.error("Échec de l'analyse. Saisissez votre nom manuellement.");
    } finally {
      setIsExtractingId(false);
    }
  };

  const handleFileChange = async (e, type) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      return toast.error(`"${file.name}" dépasse 8 Mo.`);
    }
    setFiles((p) => ({ ...p, [type]: file }));
    if (type === "cni") {
      await extractDataWithGemini(file);
    }
  };

  const isNonMotorized =
    typeVehicule === "pieton" || typeVehicule === "bicyclette";

  const handleInscription = async (e) => {
    e.preventDefault();

    let phoneLocal = cleanPhone(telephone).replace(/\D/g, "");
    if (phoneLocal.startsWith("225") && phoneLocal.length === 13) {
      phoneLocal = phoneLocal.slice(3);
    }
    if (phoneLocal.length === 9) phoneLocal = "0" + phoneLocal;

    if (phoneLocal.length !== 10) {
      return toast.error("Numéro WhatsApp invalide (10 chiffres).");
    }

    if (!nomCompletExtrait.trim() || nomCompletExtrait.trim().length < 5) {
      return toast.error("Veuillez renseigner votre nom complet.");
    }
    if (!isNonMotorized && !marqueVehicule)
      return toast.error("Sélectionnez la marque du véhicule.");
    if (!isNonMotorized && !plaque.trim()) {
      return toast.error("Le numéro d'immatriculation est obligatoire.");
    }
    if (
      !files.pfp ||
      !files.cni ||
      (!isNonMotorized && (!files.engin || !files.permis))
    ) {
      return toast.error("Joignez tous les documents obligatoires.");
    }
    if (pattern.length < 3)
      return toast.error("Le schéma doit comporter au moins 3 points.");
    if (!contrat)
      return toast.error("Vous devez accepter le contrat de partenariat.");

    const phoneE164 = "225" + phoneLocal;
    const patternString = pattern.join("-");

    setLoading(true);
    try {
      const [snapLocal, snapE164] = await Promise.all([
        getDocs(
          query(collection(db, "users"), where("telephone", "==", phoneLocal))
        ),
        getDocs(
          query(collection(db, "users"), where("telephone", "==", phoneE164))
        ),
      ]);

      if (!snapLocal.empty || !snapE164.empty) {
        setLoading(false);
        return toast.error("Ce numéro est déjà associé à un compte.");
      }

      setLoadingStep("Téléversement des fichiers...");
      const pUrl = await uploadToCloudinary(files.pfp);
      const cUrl = await uploadToCloudinary(files.cni);
      const vUrl =
        !isNonMotorized && files.engin
          ? await uploadToCloudinary(files.engin)
          : "";
      const perUrl =
        !isNonMotorized && files.permis
          ? await uploadToCloudinary(files.permis)
          : "";

      setLoadingStep("Création du compte...");
      const technicalEmail =
        `${phoneLocal}@livraison-moto.firebaseapp.com`.toLowerCase();
      const password = generatePatternPassword(pattern, phoneLocal);

      const creds = await createUserWithEmailAndPassword(
        auth,
        technicalEmail,
        password
      );
      const user = creds.user;
      await user.getIdToken(true);
      await new Promise((res) => setTimeout(res, 1000));

      setLoadingStep("Enregistrement du profil...");
      const payload = {
        uid: user.uid,
        nomComplet: nomCompletExtrait.trim().toUpperCase(),
        telephone: phoneLocal,
        telephoneE164: phoneE164,
        phone: phoneLocal,
        whatsappLid: "", // Rempli automatiquement au premier message sur WhatsApp
        email: technicalEmail,
        technicalEmail,
        role: config.role,
        sectorZone: zoneKey,
        zone: zoneKey,
        typeVehicule,
        marqueVehicule: isNonMotorized ? "AUCUNE" : (marqueVehicule || "AUTRE"),
        plaque: isNonMotorized ? "AUCUNE" : plaque.trim().toUpperCase(),
        photoProfileURL: pUrl,
        vehiclePhotoURL: vUrl,
        cniURL: cUrl,
        permisURL: perUrl,
        cniVerified: false,
        solde: 0,
        jetons: 3000,
        isCertified: false,
        isAvailable: true,
        isOnline: true,
        isActive: true,
        contactSaved: false,
        method: "pattern",
        mamboLockPattern: patternString,
        createdAt: serverTimestamp(),
      };

      await setDocWithRetry(doc(db, "users", user.uid), payload);
      await setDocWithRetry(doc(db, "phoneIndex", phoneE164), {
        uid: user.uid,
        email: technicalEmail,
        role: config.role,
        sectorZone: zoneKey,
        zone: zoneKey,
        telephone: phoneLocal,
        telephoneE164: phoneE164,
        mamboLockPattern: patternString,
        method: "pattern",
        createdAt: serverTimestamp(),
      });

      setLoadingStep("");
      setShowWelcome(true);
    } catch (err) {
      console.error("Erreur Inscription:", err);
      toast.error(err.message || "Échec de l'inscription.");
    } finally {
      setLoading(false);
    }
  };

  const handleCloseWelcome = () => {
    setShowWelcome(false);
    navigate("/livreur-home", { replace: true });
  };

  return (
    <div className="inscription-livreur-container">
      <ToastContainer theme="dark" position="top-center" />

      {/* HEADER */}
      <div className="premium-header">
        <button
          className="back-btn"
          onClick={() => navigate(-1)}
          type="button"
        >
          <ArrowLeft size={20} />
        </button>
        <h1>FLOTTE MAMBO</h1>
        <p>Inscription - Zone : {config.name}</p>
      </div>

      {/* FORMULAIRE CENTRÉ */}
      <div className="auth-wrapper">
        <div className="auth-container">
          <form onSubmit={handleInscription} className="auth-form">
            {/* TÉLÉPHONE (Pleine largeur) */}
            <div className="input-field full-width">
              <label>NUMÉRO WHATSAPP</label>
              <input
                type="tel"
                placeholder="Ex: 0707070707"
                value={telephone}
                onChange={(e) => setTelephone(e.target.value)}
                required
              />
            </div>

            {/* CNI */}
            <div className="upload-group">
              <label>PIÈCE D'IDENTITÉ (CNI)</label>
              <label className={`upload-box ${files.cni ? "completed" : ""}`}>
                <Upload size={20} />
                <span>
                  {files.cni ? files.cni.name : "Importer votre CNI (Recto)"}
                </span>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={(e) => handleFileChange(e, "cni")}
                  hidden
                  required
                />
              </label>

              {isExtractingId && (
                <p style={{ color: "#38bdf8", fontSize: "12px", marginTop: "8px" }}>
                  Analyse de la CNI en cours...
                </p>
              )}

              {idExtracted && nomCompletExtrait && (
                <div
                  style={{
                    color: "#10b981",
                    fontSize: "13px",
                    fontWeight: "700",
                    marginTop: "10px",
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                    background: "rgba(16,185,129,0.1)",
                    padding: "10px 12px",
                    borderRadius: "12px",
                    border: "1px solid #10b981",
                  }}
                >
                  <CheckCircle size={16} /> Nom extrait : {nomCompletExtrait}
                </div>
              )}

              {files.cni && (ocrFailed || !idExtracted) && !isExtractingId && (
                <div className="input-field" style={{ marginTop: "14px" }}>
                  <label style={{ color: "#f59e0b" }}>
                    NOM COMPLET (saisie manuelle de secours)
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: KOUASSI JEAN MARC"
                    value={nomCompletExtrait}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      setNomCompletExtrait(val);
                      setIdExtracted(val.trim().length >= 5);
                    }}
                    style={{ borderColor: "#f59e0b", background: "#fffbeb" }}
                  />
                </div>
              )}
            </div>

            {/* PHOTO DE PROFIL */}
            <div className="upload-group">
              <label>PHOTO DE PROFIL</label>
              <label className={`upload-box ${files.pfp ? "completed" : ""}`}>
                <Upload size={20} />
                <span>
                  {files.pfp ? files.pfp.name : "Importer une photo de profil"}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleFileChange(e, "pfp")}
                  hidden
                  required
                />
              </label>
            </div>

            {/* CHOISISSEZ VOTRE ENGIN (Pleine largeur) */}
            <div className="full-width">
              <label style={{ color: "#64748b", fontSize: "11px", fontWeight: "800", marginBottom: "8px", display: "block" }}>
                CHOISISSEZ VOTRE ENGIN
              </label>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(90px, 1fr))",
                  gap: "10px",
                }}
              >
                {config.vehicles.map((v) => {
                  const isSelected = typeVehicule === v.id;
                  return (
                    <div
                      key={v.id}
                      onClick={() => {
                        setTypeVehicule(v.id);
                        setMarqueVehicule("");
                      }}
                      style={{
                        background: isSelected
                          ? "rgba(16, 185, 129, 0.15)"
                          : "#ffffff",
                        border: isSelected
                          ? "2px solid #10b981"
                          : "1px solid #cbd5e1",
                        borderRadius: "16px",
                        padding: "10px 6px",
                        textAlign: "center",
                        cursor: "pointer",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: "6px",
                      }}
                    >
                      {v.img && (
                        <img
                          src={v.img}
                          alt={v.label}
                          style={{ height: "38px", objectFit: "contain" }}
                        />
                      )}
                      <span
                        style={{
                          color: isSelected ? "#059669" : "#475569",
                          fontSize: "11px",
                          fontWeight: isSelected ? "800" : "600",
                        }}
                      >
                        {v.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* MARQUE & PLAQUE SI MOTORISÉ */}
            {!isNonMotorized && (
              <>
                <div className="input-field">
                  <label>MARQUE DU VÉHICULE</label>
                  <select
                    value={marqueVehicule}
                    onChange={(e) => setMarqueVehicule(e.target.value)}
                    required={!isNonMotorized}
                  >
                    <option value="">Sélectionner la marque</option>
                    {(MARQUES[typeVehicule] || MARQUES.moto).map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="input-field">
                  <label>IMMATRICULATION / PLAQUE</label>
                  <input
                    type="text"
                    placeholder="Ex: 1234 AB 01"
                    value={plaque}
                    onChange={(e) => setPlaque(e.target.value)}
                    required
                  />
                </div>

                <div className="upload-group">
                  <label>PHOTO DE L'ENGIN</label>
                  <label
                    className={`upload-box ${files.engin ? "completed" : ""}`}
                  >
                    <Upload size={20} />
                    <span>
                      {files.engin
                        ? files.engin.name
                        : "Importer une photo du véhicule"}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleFileChange(e, "engin")}
                      hidden
                      required
                    />
                  </label>
                </div>

                <div className="upload-group">
                  <label>PERMIS DE CONDUIRE</label>
                  <label
                    className={`upload-box ${files.permis ? "completed" : ""}`}
                  >
                    <Upload size={20} />
                    <span>
                      {files.permis
                        ? files.permis.name
                        : "Importer votre permis de conduire"}
                    </span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      onChange={(e) => handleFileChange(e, "permis")}
                      hidden
                      required
                    />
                  </label>
                </div>
              </>
            )}

            {/* SCHÉMA DE SÉCURITÉ (Pleine largeur) */}
            <div
              className="full-width"
              style={{
                background: "#ffffff",
                padding: "16px",
                borderRadius: "20px",
                border: "1px solid #cbd5e1",
                textAlign: "center",
              }}
            >
              <div
                style={{
                  color: "#64748b",
                  fontSize: "11px",
                  fontWeight: "800",
                  marginBottom: "12px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                }}
              >
                <Lock size={14} /> DÉFINISSEZ VOTRE SCHÉMA DE SÉCURITÉ
              </div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "center",
                  touchAction: "none",
                }}
              >
                <MamboLock
                  onChange={(pat) => setPattern(pat)}
                  onComplete={(pat) => setPattern(pat)}
                  size={180}
                />
              </div>
            </div>

            {/* CONTRAT (Pleine largeur) */}
            <div
              className="full-width"
              style={{
                display: "flex",
                alignItems: "center",
                gap: "12px",
                background: "#ffffff",
                padding: "12px",
                borderRadius: "14px",
                border: "1px solid #cbd5e1",
              }}
            >
              <input
                type="checkbox"
                id="contrat"
                checked={contrat}
                onChange={(e) => setContrat(e.target.checked)}
                style={{
                  width: "20px",
                  height: "20px",
                  accentColor: "#10b981",
                  cursor: "pointer",
                }}
              />
              <label
                htmlFor="contrat"
                style={{
                  color: "#475569",
                  fontSize: "12px",
                  fontWeight: "600",
                  cursor: "pointer",
                  margin: 0,
                }}
              >
                J'accepte les termes du contrat de partenariat Mambo
              </label>
            </div>

            {/* BOUTON VALIDATION (Pleine largeur) */}
            <button type="submit" className="login-btn full-width" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="animate-spin" size={20} />
                  <span>{loadingStep || "Traitement..."}</span>
                </>
              ) : (
                "VALIDER L'INSCRIPTION"
              )}
            </button>
          </form>
        </div>
      </div>

      {/* MODAL DE BIENVENUE */}
      <WelcomeModal
        isOpen={showWelcome}
        onClose={handleCloseWelcome}
        driverName={nomCompletExtrait}
        bonusAmount={3000}
      />
    </div>
  );
}