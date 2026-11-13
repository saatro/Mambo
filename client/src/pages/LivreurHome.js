import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  CheckCircle2,
  Loader2,
  Navigation,
  Phone,
  Menu,
  Wallet,
  Coins,
  Power,
  Zap,
  X,
  AlertCircle,
  ShoppingBag,
  ShieldCheck,
  MapPin,
  User,
} from "lucide-react";
import { auth, db } from "../firebase";
import {
  doc,
  setDoc,
  getDoc,
  onSnapshot,
  updateDoc,
  serverTimestamp,
  runTransaction,
  query,
  collection,
  where,
  or,
  increment,
  addDoc,
  getDocs,
  limit,
} from "firebase/firestore";

import MamboLock from "../components/MamboLock";
import CargoTypeSelector from "../components/CargoTypeSelector";
import WelcomeModal from "../components/WelcomeModal";

import SideMenu from "../components/SideMenu";
import PhoneVerifyGate from "../components/PhoneVerifyGate";
import UltimateDrivingView from "../components/UltimateDrivingView";
import useCourseRoute from "../hooks/useCourseRoute";
import Map3D from "../components/Map3D/Map3D";
import "./LivreurHome.css";

import { getDriverMarkerIcon } from "../utils/driverIcons";

// --- Envoi d'un message in-app générique ---
async function sendInAppMessage({ receiverId, text, orderId, orderDocId, courseId, type, extraData = {} }) {
  if (!receiverId || !text) return;
  try {
    await addDoc(collection(db, "inAppMessages"), {
      orderId: orderId || courseId,
      orderDocId: orderDocId || null,
      courseId: courseId || null,
      senderId: "system_mambo",
      senderName: "Mambo - Suivi de commande",
      receiverId: receiverId,
      text: text,
      timestamp: serverTimestamp(),
      createdAt: serverTimestamp(),
      read: false,
      role: "system",
      ...(type ? { type } : {}),
      ...extraData,
    });
  } catch (e) {
    console.error("Erreur création message inApp :", e);
  }
}

// --- Envoi d'un message in-app au client ---
async function sendClientInAppMessage({ mission, text, type, extraData }) {
  if (!mission || !text) return;
  const docIdCandidates = [mission.orderId, mission.linkedOrderId, mission.id].filter(Boolean);
  let clientId = mission.clientId || mission.clientUserId || mission.userId || null;
  let humanOrderId = null;
  let orderDocId = null;

  for (const candidate of docIdCandidates) {
    try {
      const snap = await getDoc(doc(db, "orders", candidate));
      if (snap.exists()) {
        const od = snap.data();
        orderDocId = snap.id;
        humanOrderId = od.orderId || null;
        clientId = od.clientId || od.userId || clientId;
        break;
      }
    } catch (e) {
      console.warn("Lecture commande impossible :", e);
    }
  }

  if (!clientId) {
    console.warn("Message in-app non envoyé : client introuvable pour la course", mission.id);
    return;
  }

  await sendInAppMessage({
    receiverId: clientId,
    text,
    orderId: humanOrderId || orderDocId || docIdCandidates[0] || mission.id,
    orderDocId,
    courseId: mission.id,
    type,
    extraData,
  });
}

// --- Notification de l'arrivée du livreur chez le client (Envoyé au VENDEUR) ---
async function notifyVendeurArrivalAtClient(mission) {
  if (!mission) return;
  let vendeurId = mission.vendeurId || mission.sellerId || mission.storeId || null;
  const docIdCandidates = [mission.orderId, mission.linkedOrderId, mission.id].filter(Boolean);
  let humanOrderId = null;
  let orderDocId = null;

  for (const candidate of docIdCandidates) {
    try {
      const snap = await getDoc(doc(db, "orders", candidate));
      if (snap.exists()) {
        const od = snap.data();
        orderDocId = snap.id;
        humanOrderId = od.orderId || null;
        vendeurId = od.vendeurId || od.sellerId || od.storeId || vendeurId;
        break;
      }
    } catch (e) {
      console.warn("Erreur lecture commande vendeur :", e);
    }
  }

  if (!vendeurId) {
    console.warn("Vendeur non trouvé pour la notification d'arrivée.");
    return;
  }

  await sendInAppMessage({
    receiverId: vendeurId,
    text: `📍 Le livreur est arrivé à l'adresse du client pour la commande #${humanOrderId || orderDocId || mission.id}.`,
    orderId: humanOrderId || orderDocId || mission.id,
    orderDocId,
    courseId: mission.id,
    type: "vendeur_arrival_alert",
  });
}

// --- Invitation au Paiement Wave envoyée au CLIENT avant la livraison finale ---
async function sendPaymentRequestToClient(mission) {
  if (!mission) return;

  const isDirectCourse = !mission.orderId && !mission.linkedOrderId && !mission.vendeurId;
  if (isDirectCourse) return;

  let vendeurId = mission.vendeurId || mission.sellerId || mission.storeId || null;
  let articleAmount = 0;
  const deliveryFee =
    Number(mission.price || mission.proposedPrice || mission.finalPrice || mission.basePrice || 0) || 1000;

  const docIdCandidates = [mission.orderId, mission.linkedOrderId, mission.id].filter(Boolean);
  let humanOrderId = null;
  let orderDocId = null;

  for (const candidate of docIdCandidates) {
    try {
      const snap = await getDoc(doc(db, "orders", candidate));
      if (snap.exists()) {
        const od = snap.data();
        orderDocId = snap.id;
        humanOrderId = od.orderId || null;
        vendeurId = od.vendeurId || od.sellerId || od.storeId || vendeurId;
        articleAmount = Number(od.amount || od.montantArticles || od.totalAmount || od.prixTotal || articleAmount);
        break;
      }
    } catch (e) {
      console.warn("Erreur lecture details paiement :", e);
    }
  }

  let vendeurWaveNumber = "";
  if (vendeurId) {
    try {
      const vendeurDoc = await getDoc(doc(db, "users", vendeurId));
      if (vendeurDoc.exists()) {
        const vData = vendeurDoc.data();
        vendeurWaveNumber = vData.telephone || "";
      }
    } catch (e) {
      console.warn("Erreur profil vendeur Wave :", e);
    }
  }

  const paymentUrl = `/payer-vendeur?orderId=${encodeURIComponent(humanOrderId || orderDocId || mission.id)}&vendeurId=${encodeURIComponent(vendeurId || "")}&amount=${articleAmount}&deliveryFee=${deliveryFee}`;
  const messageText = `💳 Le livreur est à votre adresse. Merci d'effectuer le règlement de ${articleAmount.toLocaleString("fr-FR")} FCFA au vendeur via Wave (${vendeurWaveNumber || "non renseigné"}) et ${deliveryFee.toLocaleString("fr-FR")} F au livreur pour la livraison.`;

  await sendClientInAppMessage({
    mission,
    text: messageText,
    type: "payment_request",
    extraData: {
      paymentUrl,
      vendeurWaveNumber,
      amount: articleAmount,
      articleAmount,
      deliveryFee,
    },
  });
}

const DEFAULT_ABIDJAN_CENTER = [5.36, -4.0083];
const ALERT_SOUND_URL = "https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3";
const OFFER_TIMEOUT_MS = 55 * 1000;
const ADMIN_PHONE = "0778073456";
const ASSISTANT_LS_KEY = "livreur_assistant_validated";

const PASS_FREE_PRICES = {
  abidjan: { h12: 2000, h24: 5000 },
  externe: { h12: 500, h24: 1000 },
};

const STATUS_FR = {
  pending: "En attente",
  offering: "Proposition",
  accepted: "En route vers le point de ramassage",
  arrived_at_pickup: "Arrivé au ramassage",
  ready_for_pickup: "Prêt pour enlèvement",
  in_transit: "En cours de livraison client",
  arrived_at_client: "Arrivé chez le client",
  completed: "Terminée",
  cancelled: "Annulée",
  rejected: "Refusée",
};

// Calcule l'angle en degrés entre deux points GPS pour orienter le véhicule
function calculateBearing(start, end) {
  if (!start || !end) return 0;
  const [lat1, lon1] = start;
  const [lat2, lon2] = end;
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const y = Math.sin(dLon) * Math.cos(lat2 * (Math.PI / 180));
  const x =
    Math.cos(lat1 * (Math.PI / 180)) * Math.sin(lat2 * (Math.PI / 180)) -
    Math.sin(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) * Math.cos(dLon);
  let brng = Math.atan2(y, x) * (180 / Math.PI);
  return (brng + 360) % 360;
}

// Bornes du panneau inférieur (en vh)
const PANEL_MIN_VH = 16; // = --lh-panel-min du CSS
const PANEL_MAX_VH = 85; // = --lh-panel-max du CSS
// Marges de sécurité autour des marqueurs pour le cadrage de la carte (px)
const MAP_TOP_MARGIN = 60;    // hauteur d'une épingle (44) + respiration
const MAP_BOTTOM_MARGIN = 44; // étiquette sous l'épingle + respiration

export default function LivreurHome() {
  const [courses, setCourses] = useState([]);
  const [livreurVehicle, setLivreurVehicle] = useState("moto");
  const [livreurName, setLivreurName] = useState("Livreur");
  const [driverZoneName, setDriverZoneName] = useState("Zone");
  const [isOnline, setIsOnline] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState(true);

  const [mission, setMission] = useState(null);
  const [articlePaymentValidated, setArticlePaymentValidated] = useState(false);
  const orderPaymentUnsubRef = useRef(null);
  const [myPos, setMyPos] = useState(DEFAULT_ABIDJAN_CENTER);
  const [userData, setUserData] = useState(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [navigationMode, setNavigationMode] = useState(false);
  // Hauteur du panneau : "auto" (null) = s'adapte au contenu ; sinon hauteur fixée par le glisser (px)
  const [panelFixed, setPanelFixed] = useState(null);
  // Marges de cadrage de la carte = zone réellement masquée par l'en-tête (haut) et le panneau (bas)
  const [mapInsets, setMapInsets] = useState({ top: MAP_TOP_MARGIN, bottom: 260 });
  const panelRef = useRef(null);
  const headerRef = useRef(null);
  const mapLayerRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const rootRef = useRef(null); // porte les variables CSS --lh-panel-h (mesurée) et --lh-panel-fixed
  const dragRef = useRef(null); // geste en cours : { id, startY, startH, h, raf }

  const [showPassModal, setShowPassModal] = useState(false);
  const [showBadgeModal, setShowBadgeModal] = useState(false);
  const [showAssistantModal, setShowAssistantModal] = useState(false);
  const [assistantSaving, setAssistantSaving] = useState(false);
  const [internalAlert, setInternalAlert] = useState(null);

  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isNotifyingArrival, setIsNotifyingArrival] = useState(false);
  const [offerCountdown, setOfferCountdown] = useState(null);

  const audioRef = useRef(new Audio(ALERT_SOUND_URL));
  const lastUpdateRef = useRef(0);
  const prevMissionIdRef = useRef(null);
  const offerTimerRef = useRef(null);

  const showAlert = useCallback((message, type = "error") => {
    setInternalAlert({ message, type });
    setTimeout(() => setInternalAlert(null), 4000);
  }, []);


  useEffect(() => {
    const user = auth?.currentUser;
    if (!user) return;

    const unsubUser = onSnapshot(doc(db, "users", user.uid), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setUserData(data);
        setIsOnline(!!data.isOnline);
        const vType = (data.typeVehicule || data.vehicleType || "moto")
          .toString()
          .toLowerCase()
          .trim();
        setLivreurVehicle(vType);
        if (data.fullName || data.nom || data.nomComplet) {
          setLivreurName(data.fullName || data.nomComplet || data.nom);
        }
        if (data.zone || data.sectorZone) {
          setDriverZoneName(data.zone || data.sectorZone);
        }

        const alreadyDone = data.contactSaved === true || localStorage.getItem(ASSISTANT_LS_KEY) === "true";
        if (!alreadyDone) {
          setShowAssistantModal(true);
        } else {
          setShowAssistantModal(false);
        }
      }
      setLoadingStatus(false);
    });

    return () => unsubUser();
  }, []);

  const handleRegisterAssistant = useCallback(async () => {
    const uid = auth?.currentUser?.uid;
    setAssistantSaving(true);
    try {
      const text = encodeURIComponent(
        "Bonjour Mambo, je valide mon inscription livreur et mon canal de notification WhatsApp."
      );
      window.open(`https://wa.me/225${ADMIN_PHONE}?text=${text}`, "_blank");

      localStorage.setItem(ASSISTANT_LS_KEY, "true");
      if (uid) {
        await updateDoc(doc(db, "users", uid), {
          contactSaved: true,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      setTimeout(() => {
        setShowAssistantModal(false);
        setAssistantSaving(false);
      }, 1500);
    } catch (e) {
      console.warn("Assistant modal:", e);
      setAssistantSaving(false);
      setShowAssistantModal(false);
    }
  }, []);

  useEffect(() => {
    if (!navigator.geolocation) return;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, heading } = pos.coords;
        const newPos = [latitude, longitude];
        setMyPos(newPos);
        lastUpdateRef.current = Date.now();

        if (auth?.currentUser && isOnline) {
          const userRef = doc(db, "users", auth.currentUser.uid);
          const payload = {
            location: { lat: latitude, lng: longitude },
            updatedAt: serverTimestamp(),
          };
          // Cap réel du véhicule (seulement quand le GPS le fournit) : le client voit l'icône orientée
          if (Number.isFinite(heading)) payload.rotation = Math.round(heading);
          setDoc(userRef, payload, { merge: true }).catch((e) => console.warn("Position non publiée:", e?.message));
        }
      },
      (err) => {
        console.warn("Avertissement GPS:", err.message);
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [isOnline]);

  useEffect(() => {
    if (offerTimerRef.current) {
      clearTimeout(offerTimerRef.current);
      offerTimerRef.current = null;
    }

    if (!mission || !auth?.currentUser) {
      setOfferCountdown(null);
      return;
    }
    if (mission.status !== "pending" && mission.status !== "offering") {
      setOfferCountdown(null);
      return;
    }

    const courseId = mission.id;
    const uid = auth.currentUser.uid;
    const totalSec = Math.round(OFFER_TIMEOUT_MS / 1000);
    setOfferCountdown(totalSec);
    const startedAt = Date.now();

    const tickId = setInterval(() => {
      const left = Math.max(
        0,
        totalSec - Math.floor((Date.now() - startedAt) / 1000)
      );
      setOfferCountdown(left);
    }, 250);

    offerTimerRef.current = setTimeout(async () => {
      try {
        const courseRef = doc(db, "courses", courseId);
        const cycle = Number(mission?.offerCycle || 0) + 1;
        await updateDoc(courseRef, {
          status: "pending",
          driverId: null,
          assignedLivreurId: null,
          livreurId: null,
          lastOfferTimedOutAt: serverTimestamp(),
          lastOfferTimedOutBy: uid,
          offerCycle: cycle,
          updatedAt: serverTimestamp(),
        });
        setMission(null);
        setOfferCountdown(null);
        showAlert(
          "55 s écoulées — la course a été remise dans le circuit pour un autre livreur éligible.",
          "info"
        );
      } catch (err) {
        console.warn("Timeout offre 55s:", err?.message || err);
      }
    }, OFFER_TIMEOUT_MS);

    return () => {
      clearInterval(tickId);
      if (offerTimerRef.current) {
        clearTimeout(offerTimerRef.current);
        offerTimerRef.current = null;
      }
    };
  }, [mission, showAlert]);

  const isVehicleCompatible = useCallback((course, livreurType) => {
    const lt = (livreurType || "moto").toLowerCase().trim();
    const vt = (course?.vehicleType || "").toLowerCase();
    const vid = `${course?.vehicleId || ""} ${course?.courseMode || ""} ${course?.mode || ""}`.toLowerCase();
    const blob = `${vt} ${vid}`;

    const isMoto =
      blob.includes("moto") ||
      blob.includes("chap") ||
      blob.includes("nostress") ||
      blob.includes("no stress") ||
      blob.includes("saloni");

    const isHustle =
      blob.includes("taxi") ||
      blob.includes("hustle") ||
      blob.includes("pieton") ||
      blob.includes("piéton") ||
      blob.includes("bicycle") ||
      blob.includes("bicyclette") ||
      blob.includes("transporteur") ||
      blob.includes("arrangement");

    const isCargo =
      blob.includes("vtc") ||
      blob.includes("cargo") ||
      blob.includes("suv") ||
      blob.includes("camion") ||
      blob.includes("express") ||
      blob.includes("confort") ||
      blob.includes("standard") ||
      blob.includes("eco") ||
      (blob.includes("voiture") && !isMoto);

    const isAntara = blob.includes("antara");

    if (lt.includes("moto") || lt === "bike" || lt === "bicycle") {
      return isMoto && !isHustle && !isCargo;
    }
    if (
      lt.includes("taxi") ||
      lt.includes("hustle") ||
      lt.includes("pieton") ||
      lt.includes("piéton") ||
      lt.includes("bicycle")
    ) {
      return isHustle;
    }
    if (
      lt.includes("vtc") ||
      lt.includes("cargo") ||
      lt.includes("suv") ||
      lt.includes("eco") ||
      lt.includes("confort") ||
      lt.includes("voiture") ||
      lt.includes("camion")
    ) {
      return isCargo;
    }
    if (lt.includes("saloni")) return isMoto || blob.includes("saloni");
    if (lt.includes("antara")) return isAntara;

    return vt === lt || vid.includes(lt);
  }, []);

  useEffect(() => {
    const linkedOrderId = mission?.orderId || mission?.linkedOrderId;
    const missionStatus = mission?.status;

    if (!mission || missionStatus !== "arrived_at_client") {
      setArticlePaymentValidated(false);
      return;
    }

    if (!linkedOrderId && !mission?.vendeurId) {
      setArticlePaymentValidated(true);
      return;
    }

    let cancelled = false;
    setArticlePaymentValidated(false);

    (async () => {
      let orderDocRef = null;
      try {
        const direct = await getDoc(doc(db, "orders", linkedOrderId));
        if (direct.exists()) {
          orderDocRef = direct.ref;
        } else {
          const matchSnap = await getDocs(
            query(collection(db, "orders"), where("orderId", "==", linkedOrderId), limit(1))
          );
          if (!matchSnap.empty) orderDocRef = matchSnap.docs[0].ref;
        }
      } catch (e) {
        console.warn("Résolution commande pour validation paiement :", e);
      }
      if (cancelled || !orderDocRef) return;

      const unsub = onSnapshot(orderDocRef, (snap) => {
        if (!snap.exists()) return;
        const od = snap.data();
        const validated =
          !!od.paymentValidatedAt ||
          od.status === "paye_ia_valide" ||
          od.articlePaymentValidated === true;
        setArticlePaymentValidated(validated);
      });
      orderPaymentUnsubRef.current = unsub;
    })();

    return () => {
      cancelled = true;
      if (orderPaymentUnsubRef.current) {
        orderPaymentUnsubRef.current();
        orderPaymentUnsubRef.current = null;
      }
    };
  }, [mission]);

  useEffect(() => {
    const user = auth?.currentUser;
    if (!user || !isOnline) {
      setCourses([]);
      setMission(null);
      prevMissionIdRef.current = null;
      return;
    }

    const q = query(
      collection(db, "courses"),
      or(
        where("driverId", "==", user.uid),
        where("assignedLivreurId", "==", user.uid),
        where("livreurId", "==", user.uid),
        where("status", "in", ["pending", "offering"])
      )
    );

    const unsubCourses = onSnapshot(
      q,
      (snapshot) => {
        let docsList = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));

        docsList = docsList.filter((c) => {
          const isMine =
            c.driverId === user.uid ||
            c.assignedLivreurId === user.uid ||
            c.livreurId === user.uid;
          if (isMine) return true;

          if (c.status !== "pending" && c.status !== "offering") return false;
          if (!isVehicleCompatible(c, livreurVehicle)) return false;

          if (c.lastOfferTimedOutBy === user.uid && c.lastOfferTimedOutAt) {
            const ts = c.lastOfferTimedOutAt.toDate
              ? c.lastOfferTimedOutAt.toDate().getTime()
              : (c.lastOfferTimedOutAt.seconds || 0) * 1000;
            if (Date.now() - ts < OFFER_TIMEOUT_MS) return false;
          }
          return true;
        });

        docsList.sort((a, b) => {
          const timeA = a.createdAt?.toDate
            ? a.createdAt.toDate().getTime()
            : a.createdAt || 0;
          const timeB = b.createdAt?.toDate
            ? b.createdAt.toDate().getTime()
            : b.createdAt || 0;
          return timeB - timeA;
        });

        setCourses(docsList);

        const activeMission = docsList.find((c) =>
          [
            "pending",
            "offering",
            "accepted",
            "arrived_at_pickup",
            "in_transit",
            "arrived_at_client",
            "ready_for_pickup",
          ].includes(c.status)
        );

        if (activeMission && prevMissionIdRef.current !== activeMission.id) {
          audioRef.current.play().catch(() => {});
        }

        prevMissionIdRef.current = activeMission ? activeMission.id : null;
        setMission(activeMission || null);
      },
      (error) => {
        console.error("Erreur récupération courses:", error);
      }
    );

    return () => unsubCourses();
  }, [isOnline, livreurVehicle, isVehicleCompatible]);

  const isFreeModeActive = useCallback(() => {
    return (
      userData?.passFreeUntil &&
      userData.passFreeUntil.toDate() > new Date()
    );
  }, [userData]);

  const isExterneZone = useCallback(() => {
    const role = (userData?.role || "").toLowerCase();
    const zone = (
      userData?.zone ||
      userData?.sectorZone ||
      "abidjan"
    ).toLowerCase();
    if (role.includes("externe") || role.includes("livreur-")) return true;
    if (zone && zone !== "abidjan") return true;
    return false;
  }, [userData]);

  const passPrices = isExterneZone()
    ? PASS_FREE_PRICES.externe
    : PASS_FREE_PRICES.abidjan;

  // Même fonction que celle utilisée par la carte du client : le client voit le même véhicule
  const getDriverIconUrl = () => getDriverMarkerIcon(livreurVehicle, userData?.modeVtc);

  const toggleOnlineStatus = async () => {
    if (!auth?.currentUser) {
      showAlert("Session expirée, reconnecte-toi.");
      return;
    }
    try {
      setLoadingStatus(true);
      const newStatus = !isOnline;
      const payload = { isOnline: newStatus, updatedAt: serverTimestamp() };
      // En passant "en ligne", publie tout de suite la position : le client voit le livreur immédiatement
      if (newStatus && myPos) payload.location = { lat: myPos[0], lng: myPos[1] };
      await updateDoc(doc(db, "users", auth.currentUser.uid), payload);
      setIsOnline(newStatus);
      showAlert(`Statut : ${newStatus ? "En ligne" : "Hors ligne"}`, "success");
    } catch (e) {
      console.error(e);
      showAlert("Erreur lors du changement de statut");
    } finally {
      setLoadingStatus(false);
    }
  };

  // --- Glissement du panneau : continu, 1 pour 1 avec le doigt, sans saut au relâchement ---
  // Pendant le geste, la hauteur est écrite directement dans le DOM (variable CSS, 1 fois par image) :
  // aucun re-rendu de la page ni de la carte. L'état React n'est mis à jour qu'à la fin.
  const applyPanelHeight = (px) => {
    rootRef.current?.style.setProperty("--lh-panel-fixed", `${px}px`);
  };

  const handleDragStart = (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId); // les mouvements suivent même hors de la poignée
    // On part de la hauteur réellement affichée (auto ou fixée) : aucun saut au début du geste
    const startH = panelRef.current?.getBoundingClientRect().height || 0;
    applyPanelHeight(startH);
    dragRef.current = { id: e.pointerId, startY: e.clientY, startH, h: startH, raf: 0 };
    setIsDragging(true);
  };

  const handleDragMove = (e) => {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.id) return;
    const vh = window.innerHeight;
    d.h = Math.min(
      (PANEL_MAX_VH / 100) * vh,
      Math.max((PANEL_MIN_VH / 100) * vh, d.startH + (d.startY - e.clientY))
    );
    if (!d.raf) {
      d.raf = requestAnimationFrame(() => {
        d.raf = 0;
        applyPanelHeight(d.h);
      });
    }
  };

  const handleDragEnd = (e) => {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.id) return;
    dragRef.current = null;
    if (d.raf) cancelAnimationFrame(d.raf);
    applyPanelHeight(d.h); // dernière position exacte, sans arrondi ni "snap"
    setPanelFixed(d.h);
    setIsDragging(false);
  };

  // Mesure la zone réellement visible de la carte (sous l'en-tête, au-dessus du panneau).
  // Le cadrage de la carte s'y adapte : si le panneau grandit (nouvelle étape, contenu plus long),
  // les marqueurs restent visibles sans être cachés dessous.
  useEffect(() => {
    const measure = () => {
      const mapEl = mapLayerRef.current;
      const panelEl = panelRef.current;
      if (!mapEl || !panelEl) return;
      const m = mapEl.getBoundingClientRect();
      const p = panelEl.getBoundingClientRect();
      const h = headerRef.current?.getBoundingClientRect();
      rootRef.current?.style.setProperty("--lh-panel-h", `${Math.round(p.height)}px`); // alerte collée au panneau
      if (dragRef.current) return; // pas de recadrage pendant le geste : une seule mise à jour au relâchement
      const top = Math.round(Math.max(0, (h ? h.bottom : m.top) - m.top) + MAP_TOP_MARGIN);
      const bottom = Math.round(Math.max(0, m.bottom - p.top) + MAP_BOTTOM_MARGIN);
      setMapInsets((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
    };

    measure();
    const els = [panelRef.current, headerRef.current].filter(Boolean);
    let ro = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(measure);
      els.forEach((el) => ro.observe(el));
    }
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [navigationMode, panelFixed, isDragging]);

  // À chaque nouvelle étape de la course, le panneau se recale sur son contenu
  useEffect(() => {
    setPanelFixed(null);
  }, [mission?.id, mission?.status]);

  const price = Number(
    mission?.proposedPrice ?? mission?.price ?? mission?.finalPrice ?? 0
  );
  const basePrice = Number(mission?.basePrice ?? mission?.price ?? 0);
  const isNegoMission = !!(
    mission?.isNegoActive ||
    mission?.isArrangement ||
    mission?.courseMode?.toLowerCase?.().includes("transporteur")
  );

  const commissionRateSolde = 0.13;
  const commissionRateJeton = 0.17;
  const costSolde13 = Math.round(price * commissionRateSolde);
  const discountJetons17 = Math.round(price * commissionRateJeton);

  const needsCommission =
    mission?.needCommission === true ||
    (!!mission?.orderId && mission?.needCommission !== false);
  const commissionPaid =
    !!mission?.commissionPaid || mission?.status === "ready_for_pickup";

  const otherPendingCourses = courses.filter(
    (c) =>
      c.id !== mission?.id &&
      (c.status === "pending" || c.status === "offering")
  );

  const acceptCourseWithMode = async (courseId, mode) => {
    if (!auth?.currentUser || isProcessing) return;
    setIsProcessing(true);
    try {
      const courseRef = doc(db, "courses", courseId);
      const userRef = doc(db, "users", auth.currentUser.uid);

      let orderIdToSync = null;

      await runTransaction(db, async (transaction) => {
        const courseSnap = await transaction.get(courseRef);
        if (!courseSnap.exists()) throw new Error("Course introuvable");
        const c = courseSnap.data();
        if (c.status !== "pending" && c.status !== "offering") {
          throw new Error("Course déjà prise");
        }

        orderIdToSync = c.orderId || c.linkedOrderId || null;

        const userSnap = await transaction.get(userRef);
        if (!userSnap.exists()) throw new Error("Profil introuvable");
        const u = userSnap.data();

        const p = Number(c.proposedPrice ?? c.price ?? 0);
        const free =
          u.passFreeUntil &&
          u.passFreeUntil.toDate &&
          u.passFreeUntil.toDate() > new Date();

        if (!free) {
          if (mode === "solde") {
            const cost = Math.round(p * commissionRateSolde);
            if ((u.solde || 0) < cost) {
              throw new Error(`Solde insuffisant (${(u.solde || 0).toLocaleString()} F / Requis : ${cost.toLocaleString()} F)`);
            }
            transaction.update(userRef, {
              solde: increment(-cost),
              updatedAt: serverTimestamp(),
            });
          } else if (mode === "jeton") {
            const cost = Math.round(p * commissionRateJeton);
            if ((u.jetons || 0) < cost) {
              throw new Error(`Jetons insuffisants (${(u.jetons || 0).toLocaleString()} / Requis : ${cost.toLocaleString()})`);
            }
            transaction.update(userRef, {
              jetons: increment(-cost),
              updatedAt: serverTimestamp(),
            });
          }
        }

        transaction.update(courseRef, {
          status: "accepted",
          driverId: auth.currentUser.uid,
          assignedLivreurId: auth.currentUser.uid,
          livreurId: auth.currentUser.uid,
          acceptedAt: serverTimestamp(),
          paymentMode: free ? "pass_free" : mode,
          updatedAt: serverTimestamp(),
        });

        if (orderIdToSync) {
          const orderRef = doc(db, "orders", orderIdToSync);
          transaction.update(orderRef, {
            status: "accepte",
            driverId: auth.currentUser.uid,
            coursierId: auth.currentUser.uid,
            updatedAt: serverTimestamp(),
          });
        }
      });

      await sendClientInAppMessage({
        mission: { ...(mission || {}), id: courseId, orderId: orderIdToSync || mission?.orderId, linkedOrderId: orderIdToSync || mission?.linkedOrderId },
        text: "Un livreur a pris en charge votre commande et se dirige vers le point de ramassage.",
      });

      showAlert("Livraison acceptée !", "success");
    } catch (err) {
      console.error(err);
      showAlert(err.message || "Impossible d'accepter la course", "error");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleReject = async (courseId) => {
    if (!auth?.currentUser || isProcessing) return;
    setIsProcessing(true);
    try {
      await updateDoc(doc(db, "courses", courseId), {
        status: "pending",
        driverId: null,
        assignedLivreurId: null,
        livreurId: null,
        lastOfferTimedOutBy: auth.currentUser.uid,
        lastOfferTimedOutAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setMission(null);
      showAlert("Livraison refusée et remise dans le circuit", "info");
    } catch (err) {
      showAlert("Erreur refus");
    } finally {
      setIsProcessing(false);
    }
  };

  const updateMissionStatus = async (newStatus, e) => {
    if (e) e.stopPropagation();
    if (!mission?.id || isProcessing) return;
    setIsProcessing(true);
    try {
      const targetOrderId = mission.orderId || mission.linkedOrderId || mission.id;

      const payload = {
        status: newStatus,
        updatedAt: serverTimestamp(),
      };
      if (newStatus === "completed") {
        payload.completedAt = serverTimestamp();
      }
      await updateDoc(doc(db, "courses", mission.id), payload);

      let msgText = "";
      let mappedOrderStatus = newStatus;

      if (newStatus === "arrived_at_pickup" || newStatus === "ready_for_pickup") {
        msgText = "Votre livreur est arrivé au point de ramassage. Les articles sont en cours de préparation / vérification.";
        mappedOrderStatus = "arrived_at_pickup";
      } else if (newStatus === "in_transit") {
        msgText = "Votre livreur a récupéré votre colis et est maintenant en route pour la livraison.";
        mappedOrderStatus = "in_transit";
      } else if (newStatus === "arrived_at_client") {
        msgText = "Le livreur est arrivé chez le client.";
        mappedOrderStatus = "arrived_at_client";
      } else if (newStatus === "completed") {
        msgText = "Votre commande a été livrée avec succès ! Merci pour votre confiance.";
        mappedOrderStatus = "livre";
      }

      if (targetOrderId) {
        try {
          const orderRef = doc(db, "orders", targetOrderId);
          await updateDoc(orderRef, {
            status: mappedOrderStatus,
            updatedAt: serverTimestamp(),
          });
        } catch (e) {
          console.warn("Mise à jour directe orders ignorée si non existant:", e);
        }
      }

      if (newStatus === "arrived_at_client") {
        await notifyVendeurArrivalAtClient(mission);
        await sendPaymentRequestToClient(mission);
      } else if (msgText) {
        await sendClientInAppMessage({ mission, text: msgText });
      }

      showAlert(
        newStatus === "completed"
          ? "Livraison terminée !"
          : newStatus === "arrived_at_client"
          ? "Arrivée chez le client notifiée & invitation Wave envoyée !"
          : "Statut mis à jour",
        "success"
      );

      if (newStatus === "completed") setMission(null);
    } catch (err) {
      console.error(err);
      showAlert("Erreur lors de la mise à jour");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleNotifyArrivalAndRequestCommission = async () => {
    if (!mission?.id || isNotifyingArrival) return;
    setIsNotifyingArrival(true);
    try {
      const targetOrderId = mission.orderId || mission.linkedOrderId || mission.id;

      await updateDoc(doc(db, "courses", mission.id), {
        status: "arrived_at_pickup",
        commissionRequested: true,
        commissionRequestedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (targetOrderId) {
        try {
          await updateDoc(doc(db, "orders", targetOrderId), {
            status: "arrived_at_pickup",
            updatedAt: serverTimestamp(),
          });
        } catch (_) {}
      }

      await sendClientInAppMessage({
        mission,
        text: "Votre livreur est arrivé au point de ramassage. Les articles sont en cours de préparation / vérification.",
      });

      showAlert("Arrivée au point de ramassage notifiée", "success");
    } catch (err) {
      showAlert("Erreur notification");
    } finally {
      setIsNotifyingArrival(false);
    }
  };

  // Positions de la course : ramassage ET destination (livraison) sont toujours distincts
  const toPos = (loc) => {
    if (!loc || loc.lat == null || loc.lng == null) return null;
    const lat = Number(loc.lat);
    const lng = Number(loc.lng);
    return Number.isFinite(lat) && Number.isFinite(lng) ? [lat, lng] : null;
  };
  // Itinéraire complet tenu à jour : tronçon en cours + tronçon suivant (ramassage → livraison)
  const {
    segments: routeSegments,
    liveRoute,
    nextRoute,
    distanceKm,
    durationMin,
  } = useCourseRoute(mission, myPos);

  const pickupPoint = toPos(mission?.pickupLocation);
  const dropoffPoint = toPos(mission?.dropoffLocation);
  // Une fois le colis récupéré, il ne reste que la livraison à afficher
  const pickupDone = mission?.status === "in_transit" || mission?.status === "arrived_at_client";
  const mapPickupPos = pickupDone ? null : pickupPoint;
  // Prochain point à rejoindre : ramassage tant que le colis n'est pas récupéré, sinon la destination
  const nextStopPos = pickupDone ? dropoffPoint : (pickupPoint || dropoffPoint);

  // La navigation 3D n'a plus de sens sans course (terminée, annulée, reprise par un autre) : on revient à l'accueil
  useEffect(() => {
    if (!mission) setNavigationMode(false);
  }, [mission]);

    // --- SI LA NAVIGATION 3D EST LANCÉE (UltimateDrivingView) ---
  if (navigationMode && mission) {
    const destLabel = pickupDone
      ? mission.destination || mission.dropoffAddress || "la destination"
      : mission.pickupAddress || mission.departAdresse || "le point de ramassage";

    // Boutons d'étape et infos de course affichés dans la vue navigation (mêmes règles que le panneau de l'accueil)
    const commissionBlocked =
      (mission.status === "arrived_at_pickup" || mission.status === "ready_for_pickup") &&
      needsCommission &&
      !commissionPaid &&
      !mission?.paymentVerified;

    const navActions = [];
    if (mission.status === "accepted") {
      navActions.push({
        key: "arrived_pickup",
        label: "Arrivé au ramassage",
        variant: "indigo",
        onClick: handleNotifyArrivalAndRequestCommission,
        disabled: isNotifyingArrival || isProcessing,
        loading: isNotifyingArrival,
      });
    }
    if (mission.status === "arrived_at_pickup" || mission.status === "ready_for_pickup") {
      navActions.push({
        key: "start_delivery",
        label: "Démarrer la livraison",
        variant: commissionBlocked ? "locked" : "blue",
        onClick: (e) => updateMissionStatus("in_transit", e),
        disabled: isProcessing || commissionBlocked,
        loading: isProcessing,
      });
    }
    if (mission.status === "in_transit") {
      navActions.push({
        key: "arrived_client",
        label: "Arrivé chez le client",
        variant: "amber",
        onClick: (e) => updateMissionStatus("arrived_at_client", e),
        disabled: isProcessing,
        loading: isProcessing,
      });
    }
    if (mission.status === "arrived_at_client") {
      navActions.push({
        key: "complete",
        label: "Confirmer la remise & terminer",
        variant: articlePaymentValidated ? "success" : "locked",
        onClick: (e) => updateMissionStatus("completed", e),
        disabled: isProcessing || !articlePaymentValidated,
        loading: isProcessing,
      });
    }

    let navNotice = null;
    if (commissionBlocked) {
      navNotice = { tone: "warn", text: "Enregistrez le contact assistance et envoyez le reçu complet Wave pour valider le paiement." };
    } else if (mission.status === "arrived_at_client") {
      navNotice = articlePaymentValidated
        ? { tone: "ok", text: "Paiement du client validé. Vous pouvez remettre la commande." }
        : { tone: "warn", text: "En attente de la validation du reçu Wave… Le bouton s'activera automatiquement." };
    }
    // Les retours d'action (succès / erreur) s'affichent aussi dans la vue navigation
    if (internalAlert?.message) {
      navNotice = { tone: internalAlert.type === "success" ? "ok" : "warn", text: internalAlert.message };
    }

    const navCourseInfo = {
      statusLabel: STATUS_FR[mission.status] || String(mission.status || "").replace(/_/g, " "),
      price,
      stopLabel: pickupDone ? "Destination client" : "Ramassage",
      clientName: mission.thirdPartyName || mission.clientName || mission.nomClient || "",
      phone: mission.clientPhone || mission.clientTel || mission.telephoneClient || mission.thirdPartyPhone || "",
      modeLabel: mission.courseMode || mission.mode || "",
    };

    return (
      <UltimateDrivingView
        userPos={myPos}
        destPos={nextStopPos}
        finalDestPos={dropoffPoint}
        route={liveRoute}
        nextRoute={pickupDone ? [] : nextRoute}
        remainingDistance={distanceKm}
        estimatedTime={durationMin}
        vehicleType={livreurVehicle}
        courseMode={mission.courseMode || mission.mode || userData?.modeVtc || ""}
        destinationLabel={destLabel}
        courseInfo={navCourseInfo}
        actions={navActions}
        notice={navNotice}
        onClose={() => setNavigationMode(false)}
      />
    );
  }

  // Détermine le point vers lequel orienter le véhicule (prochain point de la route ou prochain arrêt)
  const nextTargetPoint = routeSegments?.[0]?.positions?.[1] || routeSegments?.[0]?.positions?.[0] || nextStopPos;
  const driverRotation = myPos && nextTargetPoint ? calculateBearing(myPos, nextTargetPoint) : 0;

  const driversList = myPos ? [{ 
    id: "driver", 
    lat: myPos[0], 
    lng: myPos[1], 
    iconUrl: getDriverIconUrl(),
    rotation: driverRotation // Angle calculé dynamiquement suivant la route
  }] : [];

  return (
    <div
      ref={rootRef}
      className="livreur-home-root"
      style={panelFixed != null ? { "--lh-panel-fixed": `${panelFixed}px` } : undefined}
    >
      <SideMenu isOpen={isMenuOpen} onClose={() => setIsMenuOpen(false)} />

      {/* HEADER INTÉGRÉ AVEC TOUS LES BADGES & BOUTON ASSISTANCE WAVE */}
      <div className="premium-header" ref={headerRef}>
        <button
          type="button"
          className="back-btn"
          onClick={() => setIsMenuOpen(true)}
          title="Menu"
        >
          <Menu size={20} />
        </button>

        <h2>ESPACE LIVREUR MAMBO</h2>
        <p>Gestion en direct des courses partenaires</p>

        <div className="lh-header-badges">
          <div className="lh-badge">
            <Wallet size={13} className="lh-badge-icon lh-badge-icon--solde" />
            <span className="lh-badge-value">
              {(userData?.solde || 0).toLocaleString()} F
            </span>
          </div>

          <div className="lh-badge">
            <Coins size={13} className="lh-badge-icon lh-badge-icon--jeton" />
            <span className="lh-badge-value">
              {userData?.jetons || 0}
            </span>
          </div>

          <button
            onClick={toggleOnlineStatus}
            disabled={loadingStatus}
            className={`lh-status-btn ${isOnline ? "is-online" : "is-offline"}`}
          >
            <Power size={11} /> {isOnline ? "EN LIGNE" : "HORS LIGNE"}
          </button>

          <button
            onClick={() => setShowPassModal(true)}
            className={`lh-pass-btn ${isFreeModeActive() ? "is-active" : "is-inactive"}`}
          >
            <Zap size={11} fill={isFreeModeActive() ? "white" : "none"} />
            {isFreeModeActive() ? "PASS ACTIF" : "PASS GRATUIT"}
          </button>
        </div>
      </div>

      {/* CARTE 3D INTERACTIVE EN FOND */}
      <div className="lh-map-layer" ref={mapLayerRef}>
        <Map3D
          userPos={myPos} // Position actuelle du livreur
          pickupPos={mapPickupPos}   // Point de ramassage (disparaît une fois le colis récupéré)
          pickupBadge={mapPickupPos ? "Ramassage" : ""}
          destPos={dropoffPoint}     // Destination de livraison : toujours visible
          destBadge={dropoffPoint ? "Livraison" : ""}
          route={routeSegments.flatMap((s) => s.positions || [])}
          drivers={driversList}
          routeColor="#10b981"
          fitToDrivers={true}
          followEnabled={true}
          controlsTopOffset={20}
          topInset={mapInsets.top}
          bottomInset={mapInsets.bottom}
          pitch={0}
        />
      </div>

      {/* ✅ MODAL ASSISTANT EN PREMIER (avant la vérification du numéro) */}
      {showAssistantModal && (
        <div className="lh-overlay lh-overlay--assistant">
          <div className="lh-modal-card lh-modal-card--center">
            <div className="lh-assist-icon">
              <ShieldCheck size={32} className="lh-assist-shield" />
            </div>
            <h3 className="lh-assist-title">
              Dernière étape requise
            </h3>
            <p className="lh-assist-text">
              Pour recevoir les alertes de courses et valider vos paiements Wave
              (Pass Gratuit, solde), enregistrez le contact assistant Mambo sur
              WhatsApp. Cela lie votre numéro au bot de manière sécurisée.
            </p>
            <button
              type="button"
              onClick={handleRegisterAssistant}
              disabled={assistantSaving}
              className={`lh-assist-cta ${assistantSaving ? "is-saving" : ""}`}
            >
              {assistantSaving ? (
                <>
                  <Loader2 size={18} className="lh-spin" /> Redirection...
                </>
              ) : (
                <>
                  <Phone size={18} /> Enregistrer le contact assistant
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                localStorage.setItem(ASSISTANT_LS_KEY, "true");
                setShowAssistantModal(false);
              }}
              className="lh-assist-later"
            >
              Plus tard
            </button>
          </div>
        </div>
      )}

      {/* Vérification du numéro WhatsApp : ne s'affiche qu'après la modal assistant */}
      {!showAssistantModal && <PhoneVerifyGate userData={userData} />}

      {showBadgeModal && (
        <div className="lh-overlay lh-overlay--modal">
          <div className="lh-modal-card">
            <div className="lh-modal-head">
              <h3 className="lh-modal-title">
                Mon Badge QR Livreur
              </h3>
              <button
                onClick={() => setShowBadgeModal(false)}
                className="lh-modal-close"
              >
                <X size={20} />
              </button>
            </div>

            <button
              onClick={() => setShowBadgeModal(false)}
              className="lh-modal-btn lh-modal-btn--dark"
            >
              Fermer
            </button>
          </div>
        </div>
      )}

      {showPassModal && (
        <div className="lh-overlay lh-overlay--modal">
          <div className="lh-modal-card">
            <div className="lh-modal-head">
              <h3 className="lh-modal-title">
                Pass Gratuit Livreur
              </h3>
              <button
                onClick={() => setShowPassModal(false)}
                className="lh-modal-close"
              >
                <X size={20} />
              </button>
            </div>

            <div className="lh-pass-status">
              <div className="lh-pass-status-row">
                <Zap size={24} className="lh-pass-zap" />
                <div>
                  <h4 className="lh-pass-status-title">
                    Statut du Pass
                  </h4>
                  <p className="lh-pass-status-value">
                    {isFreeModeActive() ? "Actuellement Actif" : "Inactif"}
                  </p>
                </div>
              </div>
              <p className="lh-pass-note">
                Sans commission sur les livraisons pendant la durée du Pass.
                {isExterneZone() && (
                  <span className="lh-pass-extern">
                    Tarif zone externe appliqué
                  </span>
                )}
              </p>
            </div>

            {!isFreeModeActive() && (
              <div className="lh-pass-prices">
                <p className="lh-pass-hint">
                  Enregistrez le contact assistance, payez sur Wave et envoyez le reçu complet
                </p>
                <div className="lh-pass-row">
                  <span className="lh-pass-row-label">
                    12 heures
                  </span>
                  <span className="lh-pass-row-price">
                    {passPrices.h12.toLocaleString()} F
                  </span>
                </div>
                <div className="lh-pass-row">
                  <span className="lh-pass-row-label">
                    24 heures
                  </span>
                  <span className="lh-pass-row-price">
                    {passPrices.h24.toLocaleString()} F
                  </span>
                </div>
              </div>
            )}

            <button
              onClick={() => setShowPassModal(false)}
              className="lh-modal-btn lh-modal-btn--indigo"
            >
              {isFreeModeActive() ? "Compris" : "Fermer"}
            </button>
          </div>
        </div>
      )}

      {/* ALERTE : affichée au-dessus du panneau (en dehors de lui, car il masque ce qui déborde) */}
      {internalAlert && (
        <div
          className={`lh-alert ${internalAlert.type === "success" ? "is-success" : "is-info"}`}
        >
          {internalAlert.type === "success" ? (
            <CheckCircle2 size={20} />
          ) : (
            <AlertCircle size={20} className="lh-alert-icon" />
          )}
          <span className="lh-alert-text">{internalAlert.message}</span>
        </div>
      )}

      {/* PANNEAU INFÉRIEUR */}
      <div
        ref={panelRef}
        className={`livreur-bottom-panel ${isDragging ? "is-dragging" : ""} ${
          isDragging || panelFixed != null ? "" : "is-auto"
        }`}
      >
        <div
          className="livreur-panel-handle"
          onPointerDown={handleDragStart}
          onPointerMove={handleDragMove}
          onPointerUp={handleDragEnd}
          onPointerCancel={handleDragEnd}
        >
          <div className="lh-handle-grip" />
          <span className="lh-handle-label">
            Glisser
          </span>
        </div>

        <div className="livreur-panel-scroll">
          <div className="lh-driver-head">
            <div className="lh-driver-id">
              <h3 className="lh-driver-name">
                {livreurName}
              </h3>
              <span className="lh-zone-badge">
                <ShieldCheck size={12} /> {driverZoneName}
              </span>
            </div>
          </div>

          {mission &&
          (mission.status === "pending" || mission.status === "offering") ? (
            <div className="lh-offer">
              <h4 className="lh-offer-title">
                {isNegoMission
                  ? "Livraison négociée !"
                  : "Nouvelle proposition de livraison !"}
              </h4>
              <p className="lh-offer-text">
                {isNegoMission ? (
                  <>
                    Client propose <strong>{price.toLocaleString()} F</strong>
                    {basePrice > 0 && basePrice !== price && (
                      <span className="lh-offer-ref">
                        {" "}
                        (réf. {basePrice.toLocaleString()} F)
                      </span>
                    )}
                  </>
                ) : (
                  <>Livraison de {price.toLocaleString()} F CFA.</>
                )}{" "}
                Choisissez votre mode de paiement :
              </p>

              {(mission.courseMode || mission.mode) && (
                <span className="lh-chip lh-chip--mode">
                  {mission.courseMode || mission.mode}
                </span>
              )}

              {isNegoMission && (
                <div className="lh-chips">
                  {mission.wantClim && (
                    <span className="lh-chip lh-chip--sky">
                      ❄️ Climatisation
                    </span>
                  )}
                  {mission.wantArret && (
                    <span className="lh-chip lh-chip--orange">
                      📍 Arrêt(s)
                    </span>
                  )}
                  <span className="lh-chip lh-chip--indigo">
                    Négociation
                  </span>
                </div>
              )}

              {otherPendingCourses.length > 0 && (
                <div className="lh-others">
                  <p className="lh-others-title">
                    Autres livraisons ({otherPendingCourses.length})
                  </p>
                  <div className="lh-others-list">
                    {otherPendingCourses.slice(0, 5).map((c) => {
                      const p = Number(c.proposedPrice || c.price || 0);
                      const nego = !!(c.isNegoActive || c.isArrangement);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setMission(c)}
                          className="lh-other-item"
                        >
                          <span className="lh-other-name">
                            {c.pickupAddress ||
                              c.destination ||
                              c.dropoffAddress ||
                              "Livraison"}
                          </span>
                          <span className="lh-other-price">
                            {p.toLocaleString()} F
                            {nego ? " · Négo" : ""}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {offerCountdown != null && (
                <div className="lh-countdown">
                  <div className="lh-countdown-head">
                    <span className="lh-countdown-label">
                      Temps pour accepter
                    </span>
                    <span className="lh-countdown-value">
                      {offerCountdown}s
                    </span>
                  </div>
                  <div className="lh-countdown-track">
                    <div
                      className="lh-countdown-bar"
                      style={{
                        width: `${Math.max(
                          0,
                          Math.min(100, (offerCountdown / 55) * 100)
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="lh-pay-list">
                <button
                  onClick={() => acceptCourseWithMode(mission.id, "solde")}
                  disabled={isProcessing}
                  className="lh-pay-btn lh-pay-btn--solde"
                >
                  <span className="lh-pay-btn-label">
                    <Wallet size={16} /> Payer avec Solde
                  </span>
                  <span className="lh-pay-tag lh-pay-tag--solde">
                    -13% ({costSolde13} F)
                  </span>
                </button>
                <button
                  onClick={() => acceptCourseWithMode(mission.id, "jeton")}
                  disabled={isProcessing}
                  className="lh-pay-btn lh-pay-btn--jeton"
                >
                  <span className="lh-pay-btn-label">
                    <Coins size={16} /> Payer avec Bonus Jeton
                  </span>
                  <span className="lh-pay-tag lh-pay-tag--jeton">
                    -17% (-{discountJetons17} F)
                  </span>
                </button>
              </div>

              <button
                onClick={() => handleReject(mission.id)}
                disabled={isProcessing}
                className="lh-reject-btn"
              >
                Refuser la livraison
              </button>
            </div>
          ) : mission ? (
            <div>
              <div className="lh-mission-head">
                <div className="lh-mission-left">
                  <div className="lh-mission-icon">
                    <ShoppingBag size={22} className="lh-mission-bag" />
                  </div>
                  <div>
                    <span className="lh-label">
                      Statut
                    </span>
                    <span className="lh-status-text">
                      {STATUS_FR[mission.status] ||
                        mission.status.replace(/_/g, " ")}
                    </span>
                    {(mission.courseMode || mission.mode) && (
                      <span className="lh-mode-text">
                        {mission.courseMode || mission.mode}
                      </span>
                    )}
                  </div>
                </div>
                <div className="lh-price-box">
                  <span className="lh-label">
                    Tarif
                  </span>
                  <p className="lh-price">{price} F</p>
                  {distanceKm > 0 && (
                    <p className="lh-route-meta">
                      {distanceKm} km · ~{durationMin} min
                    </p>
                  )}
                </div>
              </div>

              {[
                "accepted",
                "arrived_at_pickup",
                "ready_for_pickup",
                "in_transit",
                "arrived_at_client",
              ].includes(mission.status) && (
                <div className="lh-actions">
                  {mission.status === "accepted" && (
                    <button
                      onClick={handleNotifyArrivalAndRequestCommission}
                      disabled={isNotifyingArrival || isProcessing}
                      className="lh-action-btn lh-action-btn--indigo"
                    >
                      {isNotifyingArrival ? (
                        <>
                          <Loader2 size={16} className="lh-spin" />{" "}
                          Notification...
                        </>
                      ) : (
                        "Arrivé au point de ramassage"
                      )}
                    </button>
                  )}

                  {(mission.status === "arrived_at_pickup" ||
                    mission.status === "ready_for_pickup") && (
                    <>
                      {needsCommission && !commissionPaid && (
                        <div className="lh-notice lh-notice--warn lh-notice--tight">
                          <p className="lh-notice-text lh-notice-text--warn">
                            Enregistrez le contact assistance et envoyez le reçu complet Wave pour valider le paiement.
                          </p>
                        </div>
                      )}
                      <button
                        onClick={(e) => updateMissionStatus("in_transit", e)}
                        disabled={
                          isProcessing || 
                          (needsCommission && !commissionPaid && !mission?.paymentVerified)
                        }
                        className="lh-action-btn lh-action-btn--blue"
                      >
                        Démarrer la livraison vers le client
                      </button>
                    </>
                  )}

                  {mission.status === "in_transit" && (
                    <button
                      onClick={(e) => updateMissionStatus("arrived_at_client", e)}
                      disabled={isProcessing}
                      className="lh-action-btn lh-action-btn--amber"
                    >
                      <MapPin size={16} /> Arrivé chez le client
                    </button>
                  )}

                  {mission.status === "arrived_at_client" && (
                    <div className="lh-stack">
                      {articlePaymentValidated ? (
                        <div className="lh-notice lh-notice--ok">
                          <p className="lh-notice-text lh-notice-text--ok">
                            ✅ Paiement du client validé par le système. Vous pouvez remettre la commande.
                          </p>
                        </div>
                      ) : (
                        <div className="lh-notice lh-notice--warn">
                          <p className="lh-notice-text lh-notice-text--warn">
                            ⏳ En attente de la validation du reçu Wave par l'assistance... Le bouton s'activera automatiquement.
                          </p>
                        </div>
                      )}

                      <button
                        onClick={(e) => updateMissionStatus("completed", e)}
                        disabled={isProcessing || !articlePaymentValidated}
                        className={`lh-action-btn lh-action-btn--complete ${
                          articlePaymentValidated ? "is-ready" : "is-locked"
                        }`}
                      >
                        <CheckCircle2 size={16} /> Confirmer la remise & Terminer
                      </button>
                    </div>
                  )}
                </div>
              )}

              {[
                "accepted",
                "arrived_at_pickup",
                "ready_for_pickup",
                "in_transit",
                "arrived_at_client",
              ].includes(mission.status) && (
                <>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setNavigationMode(true);
                    }}
                    className="lh-nav-btn"
                  >
                    <Navigation size={18} className="lh-nav-icon" />{" "}
                    LANCER LA NAVIGATION 3D
                  </button>
                  <div className="lh-call-row">
                    <a
                      href={`tel:${
                        mission.clientPhone ||
                        mission.clientTel ||
                        mission.telephoneClient ||
                        mission.thirdPartyPhone ||
                        ""
                      }`}
                      onClick={(e) => e.stopPropagation()}
                      className="lh-call-btn"
                    >
                      <Phone size={16} /> APPELER CLIENT
                    </a>
                  </div>
                </>
              )}

              <div className="lh-info-card">
                <div className="lh-info-row">
                  <div className="lh-info-icon lh-info-icon--client">
                    <User size={15} />
                  </div>
                  <div>
                    <p className="lh-info-label">
                      Client
                    </p>
                    <p className="lh-info-value">
                      {mission.thirdPartyName ||
                        mission.clientName ||
                        mission.nomClient ||
                        "Non spécifié"}
                    </p>
                    <p className="lh-info-sub">
                      {mission.thirdPartyPhone ||
                        mission.clientPhone ||
                        mission.clientTel ||
                        mission.telephoneClient ||
                        "Pas de téléphone"}
                    </p>
                  </div>
                </div>
                <div className="lh-info-row">
                  <div className="lh-info-icon lh-info-icon--pickup">
                    <MapPin size={15} />
                  </div>
                  <div>
                    <p className="lh-info-label">
                      Ramassage
                    </p>
                    <p className="lh-info-value">
                      {mission.pickupAddress ||
                        mission.adresse ||
                        "Non spécifiée"}
                    </p>
                  </div>
                </div>
                {(mission.destination || mission.dropoffAddress) && (
                  <div className="lh-info-row">
                    <div className="lh-info-icon lh-info-icon--dest">
                      <MapPin size={15} />
                    </div>
                    <div>
                      <p className="lh-info-label">
                        Destination Client
                      </p>
                      <p className="lh-info-value lh-info-value--dest">
                        {mission.destination || mission.dropoffAddress}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="lh-empty">
              <p>
                En attente d'une livraison...
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}