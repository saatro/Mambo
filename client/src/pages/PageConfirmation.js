/* eslint-disable no-unused-vars */
// src/pages/PageConfirmation.js
import { addDoc, collection, doc, getDoc, updateDoc, serverTimestamp } from "firebase/firestore";
import {
  ArrowRight,
  Coins,
  Handshake,
  Loader2,
  MapPin,
  Navigation,
  Package,
  ShieldCheck,
  ShoppingBag,
  UserX,
  PhoneOff,
  Truck,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ToastContainer, toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import { auth, db } from "../firebase";

import imgAntara from "../assets/antara.png";
import carConfortImg from "../assets/car-confort.png";
import carEcoImg from "../assets/car-eco.png";
import carSuvImg from "../assets/car-suv.png";
import motoImg from "../assets/moto-3d.png";
import motoChapImg from "../assets/moto-chap.png";
import motoNoStressImg from "../assets/moto-nostress.png";
import imgMoto from "../assets/moto.png";
import imgSaloni from "../assets/saloni.png";
import taxiArrangementImg from "../assets/taxi-arrangement.png";
import taxiConfortImg from "../assets/taxi-confort.png";
import taxiEcoImg from "../assets/taxi-eco.png";
import imgVtc from "../assets/vtc.png";

import { CARGO_TYPES, MISSION_VOLUME, getMinimumCargoForMission } from "../utils/cargoTypes";

import "./PageConfirmation.css";

const API_URL = "https://mambo-5bt2.onrender.com";

const maskPhoneNumber = (phone) => {
  if (!phone) return "Non renseigné";
  const str = String(phone).trim();
  if (str.length < 8) return "********";
  const firstPart = str.slice(0, 5);
  const lastPart = str.slice(-4);
  const maskedLength = Math.max(str.length - 9, 4);
  return `${firstPart}${"*".repeat(maskedLength)}${lastPart}`;
};

const maskClientName = (name) => {
  if (!name) return "Client masqué";
  const parts = String(name).trim().split(" ");
  return parts
    .map((part) => {
      if (part.length <= 1) return part;
      return part[0] + "*".repeat(part.length - 1);
    })
    .join(" ");
};

const VEHICLE_CONFIG = {
  moto: {
    img: imgMoto,
    label: "MOTO RURALE",
    description: "Livraison rapide en zone rurale",
    features: ["Rapide", "Zone Rurale"],
    color: "#10b981",
    isRural: true,
  },
  saloni: {
    img: imgSaloni,
    label: "SALONI",
    description: "Tricycle local polyvalent",
    features: ["Pratique", "Local"],
    color: "#10b981",
    isRural: true,
  },
  antara: {
    img: imgAntara,
    label: "ANTARA",
    description: "Transport de marchandises",
    features: ["Spacieux", "Charge"],
    color: "#f97316",
    isRural: true,
  },
  vtc: {
    img: imgVtc,
    label: "CARGO RURAL",
    description: "Livraison véhicule en zone rurale",
    features: ["Sécurisé", "Zone Rurale"],
    color: "#6366f1",
    isRural: true,
  },
  moto_rurale: {
    img: imgMoto,
    label: "MOTO RURALE",
    description: "Livraison rapide en zone rurale",
    features: ["Rapide", "Zone Rurale"],
    color: "#10b981",
    isRural: true,
  },
  vtc_rural: {
    img: imgVtc,
    label: "CARGO RURAL",
    description: "Livraison véhicule en zone rurale",
    features: ["Sécurisé", "Zone Rurale"],
    color: "#6366f1",
    isRural: true,
  },
  MotoNoStress: {
    img: motoNoStressImg,
    label: "NO STRESS",
    description: "Livraison sans urgence",
    features: ["Économique", "Flexible"],
    color: "#10b981",
  },
  Moto: {
    img: motoImg,
    label: "STANDARD",
    description: "Livraison rapide sous 3h",
    features: ["Rapide", "Fiable"],
    color: "#10b981",
  },
  MotoChap: {
    img: motoChapImg,
    label: "CHAP CHAP",
    description: "Livraison immédiate",
    features: ["Ultra rapide", "Prioritaire"],
    color: "#f97316",
  },
  VtcEco: {
    img: carEcoImg,
    label: "CARGO MINI",
    description: "Livraison légère et rapide · ≤ 1 m³",
    features: ["Express", "Colis"],
    color: "#10b981",
  },
  VtcConfort: {
    img: carConfortImg,
    label: "CARGO STANDARD",
    description: "Livraison sécurisée · ≤ 2 m³",
    features: ["Standard", "Sécurisé"],
    color: "#6366f1",
  },
  VtcSuv: {
    img: carSuvImg,
    label: "CAMION",
    description: "Déménagement / gros volume · ≤ 20 m³",
    features: ["Camion", "Grand volume"],
    color: "#8b5cf6",
  },
  TaxiEco: {
    img: taxiEcoImg,
    label: "PIÉTON",
    description: "Livreur à pied · 0 à 2 km",
    features: ["Piéton", "≤ 2 km"],
    color: "#f59e0b",
    isTaxi: true,
  },
  TaxiConfort: {
    img: taxiConfortImg,
    label: "BICYCLETTE",
    description: "Livreur à vélo · 2 à 4 km",
    features: ["Vélo", "2–4 km"],
    color: "#f59e0b",
    isTaxi: true,
  },
  TaxiArrangement: {
    img: taxiArrangementImg,
    label: "TRANSPORTEUR",
    description: "Voiture / coffre — prix libre",
    features: ["Coffre", "Négociable"],
    color: "#8b5cf6",
    isTaxi: true,
    isArrangement: true,
  },
};

const VEHICLE_TO_CARGO = {
  VtcEco: "cargo_mini",
  VtcConfort: "cargo_standard",
  VtcSuv: "camion",
  vtc: "cargo_standard",
  vtc_rural: "cargo_standard",
  antara: "cargo_standard",
};

export default function PageConfirmation() {
  const location = useLocation();
  const navigate = useNavigate();
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const prevHtmlOverflowY = document.documentElement.style.overflowY;
    const prevBodyOverflowY = document.body.style.overflowY;
    document.documentElement.style.overflowY = "auto";
    document.body.style.overflowY = "auto";
    return () => {
      document.documentElement.style.overflowY = prevHtmlOverflowY;
      document.body.style.overflowY = prevBodyOverflowY;
    };
  }, []);

  const data = useMemo(() => location.state || {}, [location.state]);

  const deliveryParams = useMemo(() => {
    const dp = data.deliveryParams || {};
    const weightKg = Number(dp.weightKg ?? data.weightKg ?? data.cargoWeightKg ?? 0) || 0;
    const lengthCm = Number(dp.lengthCm ?? 0) || 0;
    const widthCm = Number(dp.widthCm ?? 0) || 0;
    const heightCm = Number(dp.heightCm ?? 0) || 0;
    const notes = dp.notes || "";
    const isWithinLimits = dp.isWithinLimits !== undefined ? !!dp.isWithinLimits : true;
    const hasCustomParams =
      weightKg > 0 || lengthCm > 0 || widthCm > 0 || heightCm > 0 || Boolean(notes);
    return {
      weightKg,
      lengthCm,
      widthCm,
      heightCm,
      notes,
      isWithinLimits,
      hasCustomParams,
    };
  }, [data]);

  const vehicleId = data.vehicle || data.vehicleId || "";
  const isTiersOrder =
    data.isTiersOrder || data.isForThirdParty || data.fromVendeur || false;
  const isStoreDelivery = !!data.isStoreDelivery;
  const isRuralCourse = !!(data.isRuralCourse || data.isRuralMode || data.isRuralZone);
  const isAbidjanToRural = !!data.isAbidjanToRural;
  const ruralSector = data.ruralSector || data.currentSectorKey || null;

  const resolvedKey = useMemo(() => {
    if (isRuralCourse && !VEHICLE_CONFIG[vehicleId]?.isRural) {
      return "moto";
    }
    if (isTiersOrder && !isRuralCourse) return "MotoNoStress";

    if (VEHICLE_CONFIG[vehicleId]) return vehicleId;
    const clean = vehicleId.toString().toLowerCase().trim();

    if (clean.includes("antara")) return "antara";
    if (clean.includes("saloni")) return "saloni";
    if (clean.includes("moto_rurale") || clean.includes("moto rurale"))
      return "moto_rurale";
    if (clean.includes("motochap") || clean.includes("moto chap"))
      return "MotoChap";
    if (clean.includes("motonos") || clean.includes("no stress"))
      return "MotoNoStress";
    if (clean.includes("moto")) return isRuralCourse ? "moto" : "Moto";
    if (
      clean.includes("vtcsuv") ||
      clean.includes("suv") ||
      clean.includes("camion")
    )
      return "VtcSuv";
    if (
      clean.includes("vtcconfort") ||
      clean.includes("confort") ||
      clean.includes("standard")
    )
      return "VtcConfort";
    if (clean.includes("vtceco") || clean.includes("express")) return "VtcEco";
    if (clean.includes("vtc") || clean.includes("cargo"))
      return isRuralCourse ? "vtc" : "VtcEco";
    if (clean.includes("taxiconfort") || clean.includes("bicycle"))
      return "TaxiConfort";
    if (
      clean.includes("taxieco") ||
      clean.includes("pieton") ||
      clean.includes("piéton")
    )
      return "TaxiEco";
    if (clean.includes("arrangement") || clean.includes("transporteur"))
      return "TaxiArrangement";
    if (clean.includes("taxi") || clean.includes("hustle")) return "TaxiEco";

    return isRuralCourse ? "vtc" : "VtcEco";
  }, [vehicleId, isRuralCourse, isTiersOrder]);

  const vehicle = VEHICLE_CONFIG[resolvedKey] || VEHICLE_CONFIG.VtcEco;

  const cargoMissionType = useMemo(() => {
    if (data.cargoMissionType) return data.cargoMissionType;
    if (data.missionType) return data.missionType;

    const k = resolvedKey;
    if (k === "VtcSuv") return "demenagement";
    if (k === "VtcConfort") return "colis_volumineux";
    if (k === "VtcEco") return "colis_standard";
    return null;
  }, [data.cargoMissionType, data.missionType, resolvedKey]);

  const missionVolumeM3 = useMemo(() => {
    const explicit = data.volumeM3 ?? data.cargoVolumeM3;
    if (explicit != null && Number.isFinite(Number(explicit))) {
      return Number(explicit);
    }
    const fromType = cargoMissionType
      ? MISSION_VOLUME[cargoMissionType]?.maxM3
      : null;
    return Number(fromType ?? (resolvedKey === "VtcSuv" ? 20 : 0));
  }, [data.volumeM3, data.cargoVolumeM3, cargoMissionType, resolvedKey]);

  const missionWeightKg = useMemo(() => {
    if (deliveryParams.weightKg > 0) return deliveryParams.weightKg;
    const explicit = data.weightKg ?? data.cargoWeightKg;
    return Number(explicit ?? (resolvedKey === "VtcSuv" ? 1500 : 0)) || 0;
  }, [deliveryParams.weightKg, data.weightKg, data.cargoWeightKg, resolvedKey]);

  const vehicleType = useMemo(() => {
    const k = resolvedKey.toLowerCase();
    if (k.includes("moto")) return "moto";
    if (k.includes("taxi")) return "taxi";
    return "vtc";
  }, [resolvedKey]);

  const isCargoMission = !!cargoMissionType && vehicleType === "vtc";

  const minimumCargo = useMemo(() => {
    if (!isCargoMission) return null;
    return getMinimumCargoForMission(cargoMissionType, missionVolumeM3);
  }, [isCargoMission, cargoMissionType, missionVolumeM3]);

  const resolvedCargoId = useMemo(() => {
    if (!isCargoMission) return null;
    if (resolvedKey === "VtcSuv") return "camion";
    if (data.cargoTypeId && CARGO_TYPES[data.cargoTypeId]) {
      return data.cargoTypeId;
    }
    return VEHICLE_TO_CARGO[resolvedKey] || minimumCargo?.id || null;
  }, [isCargoMission, resolvedKey, data.cargoTypeId, minimumCargo]);

  const cargoMismatch = useMemo(() => {
    if (!isCargoMission || !minimumCargo) return false;
    const chosenCargoId = resolvedCargoId;
    if (!chosenCargoId) return false;
    const chosenCargo = CARGO_TYPES[chosenCargoId];
    if (!chosenCargo) return false;
    if (resolvedKey === "VtcSuv" && chosenCargoId !== "camion") return true;
    return chosenCargo.maxVolumeM3 < minimumCargo.maxVolumeM3;
  }, [isCargoMission, minimumCargo, resolvedCargoId, resolvedKey]);

  const finalPrice = useMemo(() => {
    const raw =
      data.proposedPrice ??
      data.customerOffer ??
      data.price ??
      data.estimatedPrice ??
      1000;
    const n = Number(String(raw).replace(/[^0-9]/g, "")) || 0;
    return n || 1000;
  }, [data]);

  const basePrice = useMemo(() => {
    const raw = data.basePrice ?? data.price ?? 1000;
    return Number(String(raw).replace(/[^0-9]/g, "")) || 1000;
  }, [data]);

  const showPriceDiff =
    vehicle.isArrangement && basePrice > 0 && basePrice !== finalPrice;

  const handleValider = async () => {
    if (!auth.currentUser) {
      navigate("/login-client");
      return;
    }
    if (cargoMismatch) {
      toast.error("Le cargo sélectionné est insuffisant pour cette mission.");
      return;
    }
    setIsSubmitting(true);
    try {
      let clientName =
        data.prefillName ||
        data.thirdPartyName ||
        data.clientName ||
        data.nomClient ||
        "";
      let clientPhone =
        data.prefillPhone ||
        data.thirdPartyPhone ||
        data.clientPhone ||
        data.telephoneClient ||
        data.tel ||
        "";

      let realClientId =
        data.realClientId || data.clientId || auth.currentUser.uid;

      if (!clientName || !clientPhone) {
        try {
          const profSnap = await getDoc(doc(db, "users", auth.currentUser.uid));
          if (profSnap.exists()) {
            const p = profSnap.data();
            clientName = clientName || p.nom || p.nomComplet || "Client Mambo";
            clientPhone = clientPhone || p.telephone || "";
          }
        } catch (e) {
          console.warn("Impossible de charger le profil client :", e);
        }
      }

      const linkedOrderId = data.orderId || data.linkedOrderId || null;

      let vendeurId =
        data.vendeurId ||
        data.assignedCoursierId ||
        data.coursierId ||
        data.vendorId ||
        data.sellerId ||
        null;

      let vendeurPhone =
        data.vendeurPhone ||
        data.vendorPhone ||
        data.telephoneVendeur ||
        data.telVendeur ||
        data.waveVendeur ||
        "";

      if (linkedOrderId) {
        try {
          const orderSnap = await getDoc(doc(db, "orders", linkedOrderId));
          if (orderSnap.exists()) {
            const od = orderSnap.data();
            realClientId =
              realClientId || od.clientId || od.userId || auth.currentUser.uid;
            clientName = clientName || od.clientName || od.nomClient || "";
            clientPhone =
              clientPhone || od.clientPhone || od.telephoneClient || "";

            vendeurId =
              vendeurId ||
              od.vendeurId ||
              od.vendorId ||
              od.sellerId ||
              od.storeId ||
              null;
            vendeurPhone =
              vendeurPhone ||
              od.vendeurPhone ||
              od.vendorPhone ||
              od.telephoneVendeur ||
              od.telVendeur ||
              od.waveVendeur ||
              "";
          }
        } catch (e) {
          console.warn("Impossible de charger l'order liée :", e);
        }
      }

      if (vendeurId && !vendeurPhone) {
        try {
          const vendeurSnap = await getDoc(doc(db, "users", vendeurId));
          if (vendeurSnap.exists()) {
            const vp = vendeurSnap.data();
            vendeurPhone =
              vp.telephone ||
              vp.phone ||
              vp.waveMerchant ||
              vp.waveMerchantUrl ||
              vp.telephoneVendeur ||
              "";
          }
        } catch (e) {
          console.warn("Impossible de charger le profil vendeur :", e);
        }
      }

      const targetDriverId =
        data.assignedLivreurId || data.driverId || data.livreurId || null;

      const isCamionCourse = resolvedKey === "VtcSuv" || resolvedKey.toLowerCase().includes("camion");
      const finalVehicleType = isCamionCourse ? "camion" : vehicleType;
      const resolvedZone = ruralSector || data.zoneId || data.assignedCitySector || "abidjan";
      const resolvedDropoff =
        data.destination ||
        data.dest ||
        data.dropoffAddress ||
        data.targetDestination ||
        data.targetAddress ||
        data.thirdPartyLocation ||
        "";

      const courseData = {
        clientId: realClientId,
        clientUserId: realClientId,
        clientName,
        clientPhone,
        telephoneClient: clientPhone,

        orderId: linkedOrderId,
        linkedOrderId: linkedOrderId,

        vendeurId: vendeurId || null,
        vendorId: vendeurId || null,
        assignedCoursierId: vendeurId || null,
        coursierId: vendeurId || null,
        vendeurPhone: vendeurPhone || "",
        vendorPhone: vendeurPhone || "",
        telephoneVendeur: vendeurPhone || "",
        waveVendeur: vendeurPhone || "",

        pickupAddress:
          data.pickupAddress ||
          data.pickup ||
          data.departAdresse ||
          "Position actuelle",
        dropoffAddress: resolvedDropoff,
        destination: resolvedDropoff,
        pickupLocation: data.pickupLocation || null,
        dropoffLocation: data.dropoffLocation || null,

        vehicleType: finalVehicleType,
        vehicleId: resolvedKey,
        courseMode: vehicle.label,
        isCompteur: false,
        baseFare: null,
        estimatedPrice: null,
        price: finalPrice,
        basePrice: basePrice,
        proposedPrice: finalPrice,

        status: targetDriverId ? "offering" : "pending",

        needCommission: isStoreDelivery ? false : true,
        commissionPaid: isStoreDelivery ? null : true,
        commissionRequested: isStoreDelivery ? false : true,
        commissionWhatsAppSent: isStoreDelivery ? false : true,
        passationCode: null,
        paymentStatus: "pending",

        driverId: targetDriverId,
        assignedLivreurId: targetDriverId,
        livreurId: targetDriverId,
        rejectedBy: [],

        isRuralZone: isRuralCourse || vehicle.isRural || false,
        isRuralCourse: isRuralCourse || vehicle.isRural || false,
        isAbidjanToRural,
        ruralSector: resolvedZone,
        zone: resolvedZone,
        zoneId: resolvedZone,
        isForThirdParty: isTiersOrder || false,
        isTiersOrder: isTiersOrder || false,
        fromVendeur: !!data.fromVendeur,
        thirdPartyName: clientName,
        thirdPartyPhone: clientPhone,
        thirdPartyLocation: data.thirdPartyLocation || resolvedDropoff,
        isNegoActive: data.isNegoActive || false,
        isArrangement: !!vehicle.isArrangement,
        distanceKm: data.distanceKm || data.distance || 0,

        deliveryParams: {
          weightKg: deliveryParams.weightKg,
          lengthCm: deliveryParams.lengthCm,
          widthCm: deliveryParams.widthCm,
          heightCm: deliveryParams.heightCm,
          notes: deliveryParams.notes,
          isWithinLimits: deliveryParams.isWithinLimits,
        },
        packageNotes: deliveryParams.notes || "",

        cargoMissionType: cargoMissionType || (isCamionCourse ? "demenagement" : null),
        missionType: cargoMissionType || (isCamionCourse ? "demenagement" : null),
        volumeM3: isCamionCourse ? 20 : (isCargoMission ? missionVolumeM3 : 0),
        weightKg: isCamionCourse ? 1500 : (missionWeightKg || (isCargoMission ? missionWeightKg : 0)),
        cargoType: isCamionCourse ? "camion" : (resolvedCargoId || null),
        cargoTypeId: isCamionCourse ? "camion" : (resolvedCargoId || null),
        requiredCargoType: isCamionCourse ? "camion" : (minimumCargo?.id || null),
        requiredCargoMaxVolumeM3: isCamionCourse ? 20 : (minimumCargo?.maxVolumeM3 || null),
        isCargoMission: isCargoMission || isCamionCourse,
        isCamionMission: isCamionCourse,

        createdAt: serverTimestamp(),
      };

      const docRef = await addDoc(collection(db, "courses"), courseData);

      if (linkedOrderId) {
        try {
          await updateDoc(doc(db, "orders", linkedOrderId), {
            status: "attente_livreur",
            courseRequested: true,
            linkedCourseId: docRef.id,
            vendeurId: vendeurId || null,
            vendorId: vendeurId || null,
            vendeurPhone: vendeurPhone || "",
            vendorPhone: vendeurPhone || "",
            telephoneVendeur: vendeurPhone || "",
            waveVendeur: vendeurPhone || "",
            updatedAt: serverTimestamp(),
          });
        } catch (e) {
          console.warn("Impossible de mettre à jour l'order liée :", e.message);
        }
      }

      toast.success(
        isTiersOrder
          ? "Livreur réservé ! En attente de son arrivée au point de ramassage."
          : "Course confirmée !"
      );

      setTimeout(() => {
        navigate(`/tracking/${docRef.id}`, { replace: true });
      }, 800);
    } catch (err) {
      console.error("Erreur confirmation :", err);
      toast.error("Erreur lors de la validation des permissions.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const rawBeneficiaryName =
    data.prefillName ||
    data.thirdPartyName ||
    data.clientName ||
    data.nomClient ||
    "";
  const rawBeneficiaryPhone =
    data.prefillPhone ||
    data.thirdPartyPhone ||
    data.clientPhone ||
    data.telephoneClient ||
    data.tel ||
    "";

  const submitLabel = (() => {
    if (cargoMismatch) return "CARGO INSUFFISANT";
    if (isTiersOrder) return `RÉSERVER LE LIVREUR — ${finalPrice.toLocaleString()} F`;
    if (vehicle.isArrangement) return `PROPOSER ${finalPrice.toLocaleString()} F`;
    return `CONFIRMER — ${finalPrice.toLocaleString()} F`;
  })();

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate("/client-home", { replace: true });
    }
  };

  return (
    <div className="confirmation-page">
      <ToastContainer position="top-center" autoClose={2000} />

      <div className="confirmation-container">
        <div className="confirmation-header">
          <div>
            <span className="confirmation-subtitle">
              {data.isStoreDelivery
                ? "LIVRAISON BOUTIQUE"
                : isTiersOrder
                  ? "RÉSERVATION LIVREUR"
                  : "VALIDATION"}
            </span>
            <h2 className="confirmation-title">
              {vehicle.isArrangement
                ? "Prix Transporteur"
                : "Livraison"}
            </h2>
          </div>
          <div className="confirmation-icon">
            {data.isStoreDelivery ? (
              <ShoppingBag size={17} />
            ) : vehicle.isArrangement ? (
              <Handshake size={18} />
            ) : (
              <ShieldCheck size={18} />
            )}
          </div>
        </div>

        {(isRuralCourse || isAbidjanToRural) && (
  <div
    style={{
      marginBottom: 14,
      background: "#ffedd5",
      border: "1px solid #fdba74",
      color: "#9a3412",
      padding: "8px 12px",
      borderRadius: 10,
      fontSize: 12,
      fontWeight: 700,
    }}
  >
    🌾 Zone rurale {ruralSector ? `(${ruralSector.toUpperCase()})` : ""}
    {isTiersOrder ? " · Livraison pour un tiers" : ""}
  </div>
)}

        {(data.isForThirdParty || isTiersOrder) && !data.isStoreDelivery && (
          <div
            style={{
              marginBottom: 15,
              background: "#eff6ff",
              borderLeft: "4px solid #3b82f6",
              padding: 12,
              borderRadius: 8,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 6,
              }}
            >
              <p
                style={{
                  fontSize: 10,
                  color: "#3b82f6",
                  fontWeight: "bold",
                  textTransform: "uppercase",
                  margin: 0,
                }}
              >
                BÉNÉFICIAIRE
              </p>
              <span
                style={{
                  fontSize: 10,
                  background: "#dbeafe",
                  color: "#1e40af",
                  padding: "2px 6px",
                  borderRadius: 10,
                  fontWeight: 700,
                }}
              >
                Données protégées
              </span>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                margin: "4px 0",
              }}
            >
              <UserX size={15} color="#3b82f6" />
              <p
                style={{
                  fontSize: 15,
                  fontWeight: "bold",
                  color: "#1e3a8a",
                  margin: 0,
                }}
              >
                {maskClientName(rawBeneficiaryName)}
              </p>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                marginTop: 4,
              }}
            >
              <PhoneOff size={14} color="#3b82f6" />
              <p
                style={{
                  fontSize: 13,
                  color: "#1e40af",
                  margin: 0,
                  fontWeight: 600,
                  letterSpacing: "0.03em",
                }}
              >
                {maskPhoneNumber(rawBeneficiaryPhone)}
              </p>
            </div>
          </div>
        )}

        <div
          style={{
            marginBottom: 20,
            background: "linear-gradient(135deg,#f8fafc,#f1f5f9)",
            border: "1px solid #cbd5e1",
            padding: 16,
            borderRadius: 20,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              marginBottom: 12,
            }}
          >
            <div
              style={{
                background: "#475569",
                padding: 6,
                borderRadius: 10,
                color: "white",
              }}
            >
              <Coins size={16} />
            </div>
            <div>
              <h4
                style={{
                  margin: 0,
                  fontSize: 11,
                  fontWeight: 900,
                  color: "#1e293b",
                  textTransform: "uppercase",
                }}
              >
                {vehicle.isArrangement
                  ? "Votre proposition"
                  : "Montant à payer"}
              </h4>
              <p style={{ margin: 0, fontSize: 11, color: "#64748b" }}>
                {isTiersOrder
                  ? ""
                  : "Paiement en espèces à la livraison"}
              </p>
            </div>
          </div>

          <div
            style={{
              background: "white",
              padding: 13,
              borderRadius: 12,
              border: "1px solid #e2e8f0",
              textAlign: "center",
            }}
          >
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                color: "#94a3b8",
                textTransform: "uppercase",
              }}
            >
              {vehicle.label}
            </span>
            <div
              style={{
                fontSize: 29,
                fontWeight: 800,
                color: vehicle.color,
                margin: "3px 0",
              }}
            >
              {finalPrice.toLocaleString()} F CFA
            </div>
            {showPriceDiff && (
              <p
                style={{
                  fontSize: 12,
                  color: "#94a3b8",
                  textDecoration: "line-through",
                }}
              >
                Estimé : {basePrice.toLocaleString()} F
              </p>
            )}
          </div>
        </div>

        {deliveryParams.hasCustomParams && (
          <div
            style={{
              marginBottom: 20,
              background: deliveryParams.isWithinLimits ? "#f5f3ff" : "#fef2f2",
              border: `1px solid ${deliveryParams.isWithinLimits ? "#ddd6fe" : "#fecaca"}`,
              padding: 12,
              borderRadius: 16,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                marginBottom: 6,
              }}
            >
              <Package
                size={16}
                color={deliveryParams.isWithinLimits ? "#6d28d9" : "#dc2626"}
              />
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 800,
                  color: deliveryParams.isWithinLimits ? "#4c1d95" : "#991b1b",
                  textTransform: "uppercase",
                }}
              >
                Paramètres du colis
              </span>
            </div>
            <p
              style={{
                margin: 0,
                fontSize: 12,
                color: "#334155",
                fontWeight: 600,
              }}
            >
              {deliveryParams.weightKg > 0 ? `Poids : ${deliveryParams.weightKg} kg` : ""}
              {deliveryParams.weightKg > 0 &&
              (deliveryParams.lengthCm > 0 ||
                deliveryParams.widthCm > 0 ||
                deliveryParams.heightCm > 0)
                ? " · "
                : ""}
              {deliveryParams.lengthCm > 0 ||
              deliveryParams.widthCm > 0 ||
              deliveryParams.heightCm > 0
                ? `Dimensions : ${deliveryParams.lengthCm} × ${deliveryParams.widthCm} × ${deliveryParams.heightCm} cm`
                : ""}
            </p>
            {deliveryParams.notes && (
              <p
                style={{
                  margin: "4px 0 0",
                  fontSize: 11,
                  color: "#64748b",
                }}
              >
                Note : {deliveryParams.notes}
              </p>
            )}
          </div>
        )}

        {isCargoMission && minimumCargo && (
          <div
            style={{
              marginBottom: 20,
              background: "#fef3c7",
              border: "1px solid #fde68a",
              padding: 10,
              borderRadius: 16,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                marginBottom: 8,
              }}
            >
              <div
                style={{
                  background: "#d97706",
                  padding: 6,
                  borderRadius: 10,
                  color: "white",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <Truck size={16} />
              </div>
              <div>
                <h4
                  style={{
                    margin: 0,
                    fontSize: 13,
                    fontWeight: 900,
                    color: "#78350f",
                    textTransform: "uppercase",
                  }}
                >
                  Cargo requis
                </h4>
                <p style={{ margin: 0, fontSize: 11, color: "#92400e" }}>
                  {MISSION_VOLUME[cargoMissionType]?.label || "Mission Cargo"} ·{" "}
                  {missionVolumeM3} m³
                  {missionWeightKg > 0 ? ` · ${missionWeightKg} kg` : ""}
                </p>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                gap: 8,
                background: "white",
                padding: 10,
                borderRadius: 10,
                border: "1px solid #fde68a",
              }}
            >
              {Object.values(CARGO_TYPES)
                .filter((c) => c.maxVolumeM3 >= minimumCargo.maxVolumeM3)
                .map((c) => {
                  const compatible = c.id === minimumCargo.id;
                  const selected = c.id === resolvedCargoId;
                  return (
                    <div
                      key={c.id}
                      style={{
                        flex: 1,
                        padding: 8,
                        borderRadius: 8,
                        textAlign: "center",
                        background: selected
                          ? "#dbeafe"
                          : compatible
                            ? "#dcfce7"
                            : "#f1f5f9",
                        border: `1.5px solid ${
                          selected
                            ? "#2563eb"
                            : compatible
                              ? "#10b981"
                              : "#e2e8f0"
                        }`,
                      }}
                    >
                      <span
                        style={{
                          display: "block",
                          fontSize: 10,
                          fontWeight: 800,
                          color: selected
                            ? "#1e40af"
                            : compatible
                              ? "#065f46"
                              : "#64748b",
                          textTransform: "uppercase",
                        }}
                      >
                        {c.shortLabel}
                      </span>
                      <span
                        style={{
                          display: "block",
                          fontSize: 11,
                          fontWeight: 700,
                          color: selected
                            ? "#1e40af"
                            : compatible
                              ? "#047857"
                              : "#94a3b8",
                        }}
                      >
                        ≤ {c.maxVolumeM3} m³
                      </span>
                    </div>
                  );
                })}
            </div>

            {cargoMismatch && (
              <p
                style={{
                  margin: "8px 0 0",
                  fontSize: 11,
                  fontWeight: 700,
                  color: "#b91c1c",
                }}
              >
                ⚠️ Le cargo sélectionné est trop petit pour cette mission.
                Choisissez au moins {minimumCargo.label}.
              </p>
            )}
          </div>
        )}

        <div className="confirmation-card">
          <div className="vehicle-preview">
            <div className="vehicle-image-wrapper">
              <div
                className="vehicle-glow"
                style={{ background: vehicle.color }}
              />
              <img
                src={vehicle.img}
                alt={vehicle.label}
                className="vehicle-image"
              />
            </div>
            <div
              className="vehicle-badge"
              style={{ borderColor: vehicle.color }}
            >
              <span style={{ color: vehicle.color }}>{vehicle.label}</span>
            </div>
          </div>

          <div className="route-info">
            <div className="route-point">
              <div className="route-icon pickup">
                <MapPin size={16} />
              </div>
              <div className="route-text">
                <p className="route-label">DÉPART</p>
                <p className="route-address">
                  {data.pickupAddress ||
                    data.pickup ||
                    data.departAdresse ||
                    "Ma position"}
                </p>
              </div>
            </div>
            <div className="route-point">
              <div className="route-icon dropoff">
                <Navigation size={16} />
              </div>
              <div className="route-text">
                <p className="route-label">ARRIVÉE</p>
                <p className="route-address">
                  {data.destination ||
                    data.dest ||
                    data.dropoffAddress ||
                    data.targetDestination ||
                    data.targetAddress ||
                    "—"}
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="actions">
          <button
            onClick={handleValider}
            disabled={isSubmitting || cargoMismatch}
            className={`confirm-button ${isSubmitting ? "loading" : ""}`}
            style={{
              background: isSubmitting
                ? "#e2e8f0"
                : cargoMismatch
                  ? "#ef4444"
                  : vehicle.color,
              color: "white",
            }}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="spinner-icon" size={20} />
                <span>ENVOI EN COURS...</span>
              </>
            ) : (
              <>
                <span>{submitLabel}</span>
                <ArrowRight size={20} />
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleBack}
            disabled={isSubmitting}
            className="back-button"
            style={{ position: "relative", zIndex: 2, pointerEvents: "auto" }}
          >
            ← RETOUR
          </button>
        </div>
      </div>
    </div>
  );
}
