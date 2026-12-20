// src/pages/InscriptionLivreurSecteurs.jsx (Partie 1)
import React, { useState, useEffect } from "react";
import { createUserWithEmailAndPassword } from "firebase/auth";
import ConsentCheckbox from "../components/ConsentCheckbox";
import { TERMS_VERSION } from "../legal/legalConfig";
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { ArrowLeft, Loader2, Upload, Lock, Truck } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { toast, ToastContainer } from "react-toastify";
import { auth, db } from "../firebase";
import WelcomeModal from "../components/WelcomeModal";
import MamboLock from "../components/MamboLock";
import CargoTypeSelector from "../components/CargoTypeSelector";
import { getCargoTypeById } from "../utils/cargoTypes";
import { cleanPhone, generatePatternPassword, securePattern } from "../mamboUtils";
import "./InscriptionLivreurSecteurs.css";

// --- ASSETS (taxiCompteurImg retiré pour éviter l'avertissement ESLint) ---
import motoChapImg from "../assets/moto-chap.png";
import vtcConfortImg from "../assets/vtc-confort.png";
import taxiEcoImg from "../assets/taxi-eco.png";
import carSuvImg from "../assets/car-suv.png";
import taxiConfortImg from "../assets/taxi-confort.png";
import motoDefaultImg from "../assets/moto.png";
import vtcDefaultImg from "../assets/vtc.png";
import saloniImg from "../assets/saloni.png";
import antaraImg from "../assets/antara.png";

const CLOUDINARY_PRESET = "mambo_upload";
const CLOUDINARY_CLOUD = "dh157ll3x";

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
      { id: "antara", label: "Antara", img: antaraImg },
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
      { id: "antara", label: "Antara", img: antaraImg },
      { id: "pieton", label: "Piéton", img: taxiEcoImg },
      { id: "bicyclette", label: "Bicyclette", img: taxiConfortImg },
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
  antara: ["MITSUBISHI", "ISUZU", "TOYOTA DINA", "HYUNDAI HD", "BAJAJ", "AUTRE"],
};

// src/pages/InscriptionLivreurSecteurs.jsx (Partie 2)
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
  const [cargoType, setCargoType] = useState("cargo_standard");
  const [marqueVehicule, setMarqueVehicule] = useState("");
  const [pattern, setPattern] = useState([]);
  const [contrat, setContrat] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);

  const [files, setFiles] = useState({
    pfp: null,
    engin: null,
    permis: null,
  });

  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState("");
  const [showWelcome, setShowWelcome] = useState(false);

  const isCargoCategory =
    typeVehicule === "vtc" ||
    typeVehicule === "camion" ||
    typeVehicule === "antara";

  useEffect(() => {
    setTypeVehicule(config.vehicles[0].id);
    setMarqueVehicule("");
    window.scrollTo(0, 0);
  }, [zoneKey, config.vehicles]);

  const handleFileChange = (e, type) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      return toast.error(`"${file.name}" dépasse 8 Mo.`);
    }
    setFiles((p) => ({ ...p, [type]: file }));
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

    if (!nomCompletExtrait.trim() || nomCompletExtrait.trim().length < 3) {
      return toast.error("Veuillez renseigner votre nom et prénoms complets.");
    }
    if (!isNonMotorized && !marqueVehicule)
      return toast.error("Sélectionnez la marque du véhicule.");
    if (!isNonMotorized && !plaque.trim()) {
      return toast.error("Le numéro d'immatriculation est obligatoire.");
    }

    if (
      !files.pfp ||
      (!isNonMotorized && (!files.engin || !files.permis))
    ) {
      return toast.error("Joignez tous les documents obligatoires.");
    }
    if (pattern.length < 5)
      return toast.error("Le schéma doit comporter au moins 5 points.");
    if (!contrat)
      return toast.error("Vous devez accepter le contrat de partenariat.");
    if (!acceptTerms)
      return toast.error("Vous devez accepter les conditions d'utilisation et la politique de confidentialité.");

    const phoneE164 = "225" + phoneLocal;

    setLoading(true);
    try {
      // Pré-vérification du doublon : lecture de l'index (autorisée sans connexion).
      // La vraie protection reste Firebase Auth (auth/email-already-in-use).
      try {
        const snapIndex = await getDoc(doc(db, "phoneIndex", phoneE164));
        if (snapIndex.exists()) {
          setLoading(false);
          return toast.error("Ce numéro est déjà associé à un compte.");
        }
      } catch (readErr) {
        console.warn("Vérification doublon indisponible :", readErr.code);
      }

      setLoadingStep("Téléversement des fichiers...");
      const pUrl = await uploadToCloudinary(files.pfp);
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
      
      const selectedCargoConfig = getCargoTypeById(cargoType) || getCargoTypeById("cargo_standard");
      
      if (!selectedCargoConfig) {
        throw new Error("Configuration Cargo introuvable. Veuillez réessayer.");
      }

      const finalVehicleType = typeVehicule ? typeVehicule.toLowerCase().trim() : "vtc";
      const isAntara = finalVehicleType === "antara";

      const payload = {
        uid: user.uid,
        nomComplet: nomCompletExtrait.trim().toUpperCase(),
        telephone: phoneLocal,
        telephoneE164: phoneE164,
        phone: phoneLocal,
        whatsappLid: "",
        email: technicalEmail,
        technicalEmail,
        role: config.role,
        sectorZone: zoneKey,
        zone: zoneKey,
        typeVehicule: finalVehicleType,
        marqueVehicule: isNonMotorized ? "AUCUNE" : (marqueVehicule || "AUTRE"),
        plaque: isNonMotorized ? "AUCUNE" : plaque.trim().toUpperCase(),

        ...(isCargoCategory || isAntara
          ? {
              cargoType: isAntara ? "antara" : cargoType,
              cargoMaxVolumeM3: isAntara ? 10 : selectedCargoConfig.maxVolumeM3,
              cargoMaxWeightKg: isAntara ? 1000 : selectedCargoConfig.maxWeightKg,
              cargoAccepts: selectedCargoConfig.accepts || ["colis", "marchandise"],
              cargoUpdatedAt: serverTimestamp(),
            }
          : {}),

        photoProfileURL: pUrl,
        vehiclePhotoURL: vUrl,
        permisURL: perUrl,
        solde: 0,
        termsVersion: TERMS_VERSION,
        termsAcceptedAt: serverTimestamp(),
        jetons: 0, // le bonus de bienvenue (3000) est crédité par le serveur
        isCertified: false,
        isAvailable: true,
        isOnline: true,
        isActive: true,
        contactSaved: false,
        method: "pattern",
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
        method: "pattern",
        createdAt: serverTimestamp(),
      });

      setLoadingStep("Sécurisation du schéma...");
      try {
        await securePattern(pattern, "register");
      } catch (secErr) {
        console.warn("securePattern :", secErr.message);
        toast.warning("Compte créé. Votre schéma sera sécurisé à votre première connexion.");
      }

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
            {/* TÉLÉPHONE */}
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

            {/* NOM ET PRÉNOMS */}
            <div className="input-field">
              <label>NOM ET PRÉNOMS</label>
              <input
                type="text"
                placeholder="Ex: KOUASSI JEAN MARC"
                value={nomCompletExtrait}
                onChange={(e) => setNomCompletExtrait(e.target.value.toUpperCase())}
                required
              />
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

            {/* CHOISISSEZ VOTRE ENGIN */}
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

            {/* SÉLECTEUR TYPE DE CARGO */}
            {isCargoCategory && (
              <div
                className="full-width"
                style={{
                  background: "#eff6ff",
                  padding: "16px",
                  borderRadius: "16px",
                  border: "1.5px solid #bfdbfe",
                  marginTop: "8px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "12px" }}>
                  <Truck size={18} color="#2563eb" />
                  <label style={{ margin: 0, color: "#1e40af", fontWeight: "800", fontSize: "12px" }}>
                    CAPACITÉ DU VÉHICULE CARGO
                  </label>
                </div>
                <CargoTypeSelector
                  value={cargoType}
                  onChange={(val) => setCargoType(val)}
                />
              </div>
            )}

            {/* MARQUE & PLAQUE */}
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

            {/* SCHÉMA DE SÉCURITÉ */}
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

            {/* CONTRAT */}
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

            <ConsentCheckbox checked={acceptTerms} onChange={setAcceptTerms} role="livreur" />

            {/* BOUTON VALIDATION */}
            <button type="submit" className="login-btn full-width" disabled={loading || !acceptTerms}>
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