// src/pages/ClientHome.js (Partie 1)
import React, { useEffect, useMemo, useState, useCallback, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { 
  collection, 
  onSnapshot, 
  query, 
  where, 
  doc, 
  updateDoc, 
  serverTimestamp, 
  getDocs,
  limit
} from "firebase/firestore";
import {
  X, Target, Route, Search, MapPin, Banknote, User, Phone, CheckCircle2, Truck, Clock,
  Maximize2, Minimize2, Loader2, Plus
} from "lucide-react";
import { onAuthStateChanged } from "firebase/auth";
import { auth, db } from "../firebase";
import { getDriverMarkerIcon } from "../utils/driverIcons";
import { toast } from "react-toastify";
import "./ClientHome.css";
import SideNav from "../components/SideNav";
import { useCart } from "../Context/CartContext";
import "../components/SideMenu.css";

// --- COMPOSANT 3D ---
import Map3D from "../components/Map3D/Map3D";

// --- ASSETS ---
import boutonMarcheImg from "../assets/bouton-marche.png";
import motoImg from "../assets/moto-3d.png";
import motoChapImg from "../assets/moto-chap.png";
import motoNoStressImg from "../assets/moto-nostress.png";
import carConfortImg from "../assets/car-confort.png";
import carEcoImg from "../assets/car-eco.png";
import carSuvImg from "../assets/car-suv.png";
import taxiConfortImg from "../assets/taxi-confort.png";
import taxiEcoImg from "../assets/taxi-eco.png";
import taxiArrangementImg from "../assets/taxi-arrangement.png";
import courseVtcIcon from "../assets/courseVtc.png";
import livraisonMotoIcon from "../assets/livraisonMoto.png";

// Assets Rural
import imgSaloni from "../assets/saloni.png";
import imgAntara from "../assets/antara.png";
import imgMoto from "../assets/moto.png";
import imgVtc from "../assets/vtc.png";

// Illustrations
import abidjanIllustration from "../assets/abidjan-illustration.jpg";
import alepeIllustration from "../assets/alepe-illustration.jpg";
import azaguieIllustration from "../assets/azaguie-illustration.jpg";
import agbovilleIllustration from "../assets/agboville-illustration.jpg";
import adzopeIllustration from "../assets/adzope-illustration.jpg";
import dabouIllustration from "../assets/dabou-illustration.jpg";
import jacquevilleIllustration from "../assets/jacqueville-illustration.jpg";

const CONFIG = {
  DEFAULT_CENTER: [5.348, -4.03],
  DEFAULT_ZOOM: 14,
  SUGGESTION_MIN_CHARS: 3,
  DEBOUNCE_DELAY: 450,
  GEOLOCATION_OPTIONS: { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
};

const ADMIN_PHONE = "0778073456";

const SECTORS_CONFIG = {
  abidjan: { name: "ABIDJAN", img: abidjanIllustration, isRural: false, dbRole: "livreur", domain: "mambo.ci", redirect: "/client-home" },
  alepe: { name: "ALÉPÉ", img: alepeIllustration, isRural: true, dbRole: "livreur-externe", domain: "mambo-alepe.ci", redirect: "/livreur-secteur/alepe" },
  azaguie: { name: "AZAGUIÉ", img: azaguieIllustration, isRural: true, dbRole: "livreur-externe", domain: "mambo-azaguie.ci", redirect: "/livreur-secteur/azaguie" },
  agboville: { name: "AGBOVILLE", img: agbovilleIllustration, isRural: true, dbRole: "livreur-externe", domain: "mambo-agboville.ci", redirect: "/livreur-secteur/agboville" },
  adzope: { name: "ADZOPÉ", img: adzopeIllustration, isRural: true, dbRole: "livreur-externe", domain: "mambo-adzope.ci", redirect: "/livreur-secteur/adzope" },
  dabou: { name: "DABOU", img: dabouIllustration, isRural: true, dbRole: "livreur-externe", domain: "mambo-dabou.ci", redirect: "/livreur-secteur/dabou" },
  jacqueville: { name: "JACQUEVILLE", img: jacquevilleIllustration, isRural: true, dbRole: "livreur-externe", domain: "mambo-jacqueville.ci", redirect: "/livreur-secteur/jacqueville" }
};

function extractDriverCoords(d) {
  if (!d) return null;
  if (d.location?.lat != null && d.location?.lng != null) return [Number(d.location.lat), Number(d.location.lng)];
  if (d.lat != null && d.lng != null) return [Number(d.lat), Number(d.lng)];
  if (d.latitude != null && d.longitude != null) return [Number(d.latitude), Number(d.longitude)];
  return null;
}

function calculateHaversineDistance(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function generateElegantCurveRoute(p1, p2) {
  const points = [];
  const segments = 32;
  const lat1 = p1[0], lon1 = p1[1];
  const lat2 = p2[0], lon2 = p2[1];
  const midLat = (lat1 + lat2) / 2;
  const midLon = (lon1 + lon2) / 2;
  const offsetLat = (lon2 - lon1) * 0.15;
  const offsetLon = (lat1 - lat2) * 0.15;
  const controlLat = midLat + offsetLat;
  const controlLon = midLon + offsetLon;

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const currLat = (1 - t) * (1 - t) * lat1 + 2 * (1 - t) * t * controlLat + t * t * lat2;
    const currLon = (1 - t) * (1 - t) * lon1 + 2 * (1 - t) * t * controlLon + t * t * lon2;
    points.push([currLat, currLon]);
  }
  return points;
}

function hasWebGL() {
  try {
    const canvas = document.createElement("canvas");
    return !!(window.WebGLRenderingContext && (canvas.getContext("webgl") || canvas.getContext("experimental-webgl")));
  } catch (e) {
    return false;
  }
}

const MAP_BTN_GAP = 12;

function normalizeProduct(p) {
  const photos = Array.isArray(p.photos) ? p.photos : [];
  const images = Array.isArray(p.images) ? p.images : [];
  return {
    id: p.id,
    raw: p,
    name: p.nom || p.name || p.title || "Produit",
    price: Number(p.prix ?? p.price ?? 0) || 0,
    image: p.image || p.imageUrl || p.photo || photos[0] || images[0] || "",
    boutique: p.nomBoutique || p.boutique || p.enseigne || "",
    vendorId: p.vendeurId || p.vendorId || p.sellerId || p.userId || "default",
  };
}

function useElementHeight(ref, fallback, trigger) {
  const [height, setHeight] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const update = () => setHeight(Math.round(el.getBoundingClientRect().height));
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, trigger]);
  return height;
}

export default function ClientHome() {
  const navigate = useNavigate();
  const location = useLocation();

  const [marketProducts, setMarketProducts] = useState([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [currentUser] = useState(null);
  const [authUid, setAuthUid] = useState(() => auth.currentUser?.uid || null);
  const [userData, setUserData] = useState(null);
  const [isSideNavOpen, setIsSideNavOpen] = useState(false);
  const [unreadCount] = useState(0);
  const [userPos, setUserPos] = useState(null);
  const [recenterRequest, setRecenterRequest] = useState(null);
  const [pickup, setPickup] = useState("Localisation...");
  const [dest, setDest] = useState(location.state?.targetDestination || location.state?.targetAddress || location.state?.dropoffAddress || location.state?.destination || "");
  const [destPos, setDestPos] = useState(null);
  const [route, setRoute] = useState([]);
  const [distanceKm, setDistanceKm] = useState(0);
  const [activeFilter, setActiveFilter] = useState("moto");
  const [selectedVehicle, setSelectedVehicle] = useState("MotoNoStress");
  const [onlineDrivers, setOnlineDrivers] = useState([]);

  const [webglOk] = useState(() => hasWebGL());

  const headerRef = useRef(null);
  const bottomPanelRef = useRef(null);

  const [isMarketOpen, setIsMarketOpen] = useState(false);
  const [isMarketFullScreen, setIsMarketFullScreen] = useState(false);
  const [marketTab, setMarketTab] = useState("marche");
  const [marketQuery, setMarketQuery] = useState("");
  const cartCtx = useCart() || {};
  const productsLoadedRef = useRef(false);
  const touchStartYRef = useRef(null);
  const suggestTimerRef = useRef(null);
  const suggestReqRef = useRef(0);

  const headerHeight = useElementHeight(headerRef, 64);
  const panelHeight = useElementHeight(bottomPanelRef, 320, isMarketOpen);

  const [isRuralMode, setIsRuralMode] = useState(false);
  const [currentSectorKey, setCurrentSectorKey] = useState("abidjan");
  const [showSectorSelector, setShowSectorSelector] = useState(false);
  const [showSearchUI, setShowSearchUI] = useState(false);
  const [suggestions, setSuggestions] = useState([]);

  const [ruralProposedPrices, setRuralProposedPrices] = useState({});
  const [urbanNegoPrice, setUrbanNegoPrice] = useState("");

  const [showAssistanceModal, setShowAssistanceModal] = useState(false);
  const [activeCourse, setActiveCourse] = useState(null);

  const state = useMemo(() => location.state || {}, [location.state]);
  
  const isTiersFromVendeur = !!state.isTiersOrder || !!state.fromVendeur || !!state.vendeurId;
  const isTiersFromCoursier = !!state.isTiersFromCoursier || !!state.fromCoursier || !!state.coursierId;
  const isTiersActive = isTiersFromVendeur || isTiersFromCoursier;

  const [isForThirdParty, setIsForThirdParty] = useState(isTiersActive);
  const [thirdPartyNameInput, setThirdPartyNameInput] = useState(state.prefillName || state.clientName || state.nomClient || state.nom || "");
  const [thirdPartyPhoneInput, setThirdPartyPhoneInput] = useState(state.prefillPhone || state.telephone || state.clientPhone || state.telephoneClient || "");

  const [internalAlert, setInternalAlert] = useState(null);

  const configVehicules = useMemo(() => ({
    MotoNoStress: { 
      base: 1000, 
      km: 0, 
      img: motoNoStressImg, 
      type: "moto", 
      mode: "NoStress/24h", 
      isRural: false, 
      fixedRule: true,      // Active la règle de prix fixe
      fixedPrice: 1000,     // Fixe le montant à 1000 FCFA
      minPrice: 1000 
    },
    Moto: { base: 400, km: 100, img: motoImg, type: "moto", mode: "Standard/3h", isRural: false },
    // ... reste des véhicules
    MotoChap: { base: 700, km: 210, img: motoChapImg, type: "moto", mode: "ChapChap/15 min", isRural: false },
    VtcEco: { base: 2500, km: 250, img: carEcoImg, type: "vtc", mode: "Cargo mini", isRural: false },
    VtcConfort: { base: 3500, km: 300, img: carConfortImg, type: "vtc", mode: "Cargo", isRural: false },
    VtcSuv: { base: 4500, km: 350, img: carSuvImg, type: "vtc", mode: "Camion", isRural: false },
    TaxiEco: { base: 500, km: 0, img: taxiEcoImg, type: "taxi", mode: "Piéton", isRural: false, fixedRule: true, maxDist: 2, fixedPrice: 500 },
    TaxiConfort: { base: 500, km: 0, img: taxiConfortImg, type: "taxi", mode: "Bicyclette", isRural: false, fixedRule: true, maxDist: 4, fixedPrice: 500 },
    TaxiArrangement: { base: 1000, km: 250, img: taxiArrangementImg, type: "taxi", mode: "Négociable", isArrangement: true, minPrice: 2000, isRural: false },
    moto: { base: 300, km: 200, img: imgMoto, type: "moto", mode: "Moto", isRural: true },
    saloni: { base: 500, km: 150, img: imgSaloni, type: "vtc", mode: "Saloni", isRural: true },
    antara: { base: 1000, km: 200, img: imgAntara, type: "vtc", mode: "Antara", isRural: true },
    vtc: { base: 500, km: 250, img: imgVtc, type: "vtc", mode: "VTC Rural", isRural: true },
    RuralPieton: { base: 200, km: 0, img: taxiEcoImg, type: "taxi", mode: "Piéton", isRural: true, fixedRule: true, maxDist: 2, fixedPrice: 200 },
    RuralBicyclette: { base: 300, km: 0, img: taxiConfortImg, type: "taxi", mode: "Bicyclette", isRural: true, fixedRule: true, maxDist: 4, fixedPrice: 300 }
  }), []);

  const currentSectorData = useMemo(() => {
    return SECTORS_CONFIG[currentSectorKey] || { name: currentSectorKey.toLowerCase(), img: alepeIllustration, isRural: true, dbRole: "livreur-externe" };
  }, [currentSectorKey]);

  const getEstimatedTimeMinutes = useCallback(() => {
    if (distanceKm <= 0) return null;
    const vId = selectedVehicle;
    if (vId.includes("Vtc") || vId === "VtcEco" || vId === "VtcConfort" || vId === "VtcSuv" || vId === "antara" || vId === "saloni") return Math.max(2, Math.round((distanceKm / 30) * 60));
    if (vId.includes("Moto") || vId === "moto" || vId === "MotoChap" || vId === "MotoNoStress") return Math.max(3, Math.round((distanceKm / 20) * 60));
    if (vId === "TaxiConfort" || vId === "RuralBicyclette") return Math.max(4, Math.round((distanceKm / 12) * 60));
    if (vId === "TaxiEco" || vId === "RuralPieton") return Math.max(5, Math.round((distanceKm / 5) * 60));
    return Math.max(3, Math.round((distanceKm / 20) * 60));
  }, [distanceKm, selectedVehicle]);

  useEffect(() => {
    if (!isMarketOpen || productsLoadedRef.current) return;
    (async () => {
      setLoadingProducts(true);
      try {
        const snap = await getDocs(query(collection(db, "products"), limit(100)));
        setMarketProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        productsLoadedRef.current = true;
      } catch (err) {
        console.error("Erreur chargement produits:", err);
        toast.error("Impossible de charger les produits.");
      } finally {
        setLoadingProducts(false);
      }
    })();
  }, [isMarketOpen]);

  const filteredProducts = useMemo(() => {
    const q = marketQuery.trim().toLowerCase();
    const list = marketProducts.map(normalizeProduct);
    if (!q) return list;
    return list.filter((p) => `${p.name} ${p.boutique}`.toLowerCase().includes(q));
  }, [marketProducts, marketQuery]);

  const closeMarket = () => {
    setIsMarketOpen(false);
    setIsMarketFullScreen(false);
    setMarketQuery("");
  };

  const handleAddToCart = (p) => {
    const addFn = cartCtx.addToCart || cartCtx.addItem;
    if (typeof addFn !== "function") {
      toast.info("Ajout au panier indisponible pour le moment.");
      return;
    }
    addFn({
      ...p.raw,
      id: p.id,
      nom: p.name,
      prix: p.price,
      image: p.image,
      imageUrl: p.image,
      vendorId: p.vendorId,
      vendeurId: p.vendorId,
      nomBoutique: p.boutique,
      quantity: 1,
    });
    toast.success(`${p.name} ajouté au panier`);
  };

  const handleMarketHandleTouchEnd = (e) => {
    const y0 = touchStartYRef.current;
    touchStartYRef.current = null;
    if (y0 == null) return;
    const dy = e.changedTouches[0].clientY - y0;
    if (dy < -40) setIsMarketFullScreen(true);
    else if (dy > 40) {
      if (isMarketFullScreen) setIsMarketFullScreen(false);
      else closeMarket();
    }
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setAuthUid(u?.uid || null));
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authUid) { setActiveCourse(null); return undefined; }
    const q = query(collection(db, "courses"), where("clientId", "==", authUid), where("status", "in", ["accepted", "arrived_at_pickup", "ready_for_pickup", "in_transit"]));
    const unsub = onSnapshot(q, (snapshot) => {
      if (!snapshot.empty) {
        const docData = snapshot.docs[0];
        setActiveCourse({ id: docData.id, ...docData.data() });
      } else setActiveCourse(null);
    }, (err) => console.warn("Course active:", err));
    return () => unsub();
  }, [authUid]);

  const getProgressPercentage = (status) => {
    switch (status) {
      case "accepted": return 25;
      case "arrived_at_pickup": return 50;
      case "ready_for_pickup": return 75;
      case "in_transit": return 90;
      default: return 10;
    }
  };

  const getPrice = useCallback((vId) => {
    const v = configVehicules[vId];
    if (!v) return 0;
    if (v.fixedRule) return v.fixedPrice || v.base || 500;
    
    if (v.isArrangement || isRuralMode) {
      if (urbanNegoPrice && parseInt(urbanNegoPrice, 10) > 0) return parseInt(urbanNegoPrice, 10);
      if (ruralProposedPrices[vId] !== undefined) return ruralProposedPrices[vId];
      
      let baseCalc = v.base;
      if (distanceKm > 0) {
        baseCalc += distanceKm * (v.km || 200);
      }
      return Math.ceil(baseCalc / 100) * 100;
    }

    let finalPrice = v.base;
    if (distanceKm > 0) {
      let kmRate = v.km || 200;
      if (vId === "VtcEco") kmRate = 250;
      else if (vId === "VtcConfort") kmRate = 300;
      else if (vId === "VtcSuv") kmRate = 350;
      else if (vId === "Moto" || vId === "MotoChap" || vId === "moto") kmRate = 180;
      finalPrice += distanceKm * kmRate;
    }
    return Math.ceil(finalPrice / 100) * 100;
  }, [configVehicules, distanceKm, urbanNegoPrice, isRuralMode, ruralProposedPrices]);

  useEffect(() => {
    if ((selectedVehicle === "TaxiEco" || selectedVehicle === "RuralPieton") && distanceKm > 3) {
      setSelectedVehicle(isRuralMode ? "moto" : "MotoNoStress");
      toast.info("Distance supérieure à 3 km : le mode Piéton n'est plus disponible.", { autoClose: 3000 });
    } else if ((selectedVehicle === "TaxiConfort" || selectedVehicle === "RuralBicyclette") && distanceKm > 5) {
      setSelectedVehicle(isRuralMode ? "moto" : "MotoNoStress");
      toast.info("Distance supérieure à 5 km : le mode Bicyclette n'est plus disponible.", { autoClose: 3000 });
    }
  }, [distanceKm, selectedVehicle, isRuralMode]);

  useEffect(() => {
    const baseCalculatedPrice = getPrice(selectedVehicle);
    if (isRuralMode) {
      setRuralProposedPrices(prev => ({ ...prev, [selectedVehicle]: prev[selectedVehicle] !== undefined ? prev[selectedVehicle] : baseCalculatedPrice }));
    } else if (configVehicules[selectedVehicle]?.isArrangement) {
      if (!urbanNegoPrice) setUrbanNegoPrice(baseCalculatedPrice.toString());
    }
  }, [selectedVehicle, distanceKm, isRuralMode, getPrice, configVehicules, urbanNegoPrice]);

  useEffect(() => {
    if (isTiersActive) {
      setSelectedVehicle("MotoNoStress");
      setActiveFilter("moto");
      const prefilledDest = state?.targetDestination || state?.destination || state?.dropoffAddress;
      if (prefilledDest && !destPos) {
        (async () => {
          try {
            const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(prefilledDest + " Côte d'Ivoire")}`);
            const data = await res.json();
            if (data?.[0]) {
              setDestPos([parseFloat(data[0].lat), parseFloat(data[0].lon)]);
              setDest(prefilledDest);
            }
          } catch (e) { console.error(e); }
        })();
      }
    }
  }, [isTiersActive, state, destPos]);

  // ✅ CORRECTION : Requête élargie pour capter tous les types de livreurs (y compris Antara / livreurs-externes)
  useEffect(() => {
    if (!authUid) { setOnlineDrivers([]); return undefined; }
    let isMounted = true;
    const q = query(
      collection(db, "users"),
      where("isOnline", "==", true),
      where("role", "in", ["livreur", "livreur-externe", "livreur_externe", "livreur-interne"])
    );

    const unsubDrivers = onSnapshot(q, (snapshot) => {
      if (!isMounted) return;
      const driversList = snapshot.docs.map((d) => {
        const data = d.data();
        const coords = extractDriverCoords(data);
        if (!coords || !Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) return null;
        return {
          id: d.id,
          lat: coords[0],
          lng: coords[1],
          iconUrl: getDriverMarkerIcon(data.typeVehicule || data.vehicleType, data.modeVtc),
          rotation: Number(data.rotation) || 0,
        };
      }).filter(Boolean);
      setOnlineDrivers(driversList);
    }, (err) => console.warn("Livreurs en ligne:", err));

    return () => {
      isMounted = false;
      unsubDrivers();
    };
  }, [authUid]);
  // src/pages/ClientHome.js (Partie 2)

  const handleRegisterAssistance = async () => {
    const text = encodeURIComponent("Client MAMBO : Enregistrement Assistance");
    window.open(`https://wa.me/225${ADMIN_PHONE}?text=${text}`, "_blank");
    if (currentUser) {
      try {
        await updateDoc(doc(db, "users", currentUser.uid), { contactSaved: true, updatedAt: serverTimestamp() });
        setUserData((prev) => (prev ? { ...prev, contactSaved: true } : prev));
      } catch (err) { console.warn(err); }
    }
    setShowAssistanceModal(false);
    toast.success("Redirection vers WhatsApp...");
  };

  const sanitizeKey = (str) => str.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

  const buildPickupLabel = (addr, displayName) => {
    if (!addr && !displayName) return null;
    const a = addr || {};
    const parts = [a.road || a.pedestrian || a.path || a.residential || a.neighbourhood, a.suburb || a.quarter || a.city_district || a.village || a.town, a.city || a.municipality || a.county].filter(Boolean);
    if (parts.length > 0) {
      const unique = [];
      for (const p of parts) if (!unique.some((u) => u.toLowerCase() === p.toLowerCase())) unique.push(p);
      return unique.slice(0, 2).join(", ");
    }
    if (displayName) return displayName.split(",").slice(0, 2).map((s) => s.trim()).join(", ");
    return null;
  };

  useEffect(() => {
    let cancelled = false;
    if (!navigator.geolocation) {
      setInternalAlert({ type: "error", message: "GPS non supporté" });
      return undefined;
    }
    navigator.geolocation.getCurrentPosition(async (p) => {
      const coords = [p.coords.latitude, p.coords.longitude];
      if (cancelled) return;
      setUserPos(coords);
      let label = null;
      let cityKey = "";
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${coords[0]}&lon=${coords[1]}&zoom=18&addressdetails=1&accept-language=fr`, { headers: { "Accept-Language": "fr" } });
        if (res.ok) {
          const d = await res.json();
          label = buildPickupLabel(d.address, d.display_name);
          cityKey = sanitizeKey(d.address?.town || d.address?.village || d.address?.city || d.address?.suburb || "");
        }
      } catch (e) { console.warn(e); }
      if (!label) {
        try {
          const pr = await fetch(`https://photon.komoot.io/reverse?lat=${coords[0]}&lon=${coords[1]}&lang=fr`);
          if (pr.ok) {
            const pd = await pr.json();
            const feat = pd?.features?.[0];
            const props = feat?.properties || {};
            const unique = [];
            for (const x of [props.name, props.street, props.district, props.city].filter(Boolean)) if (!unique.some((u) => u.toLowerCase() === x.toLowerCase())) unique.push(x);
            label = unique.slice(0, 2).join(", ") || null;
            if (!cityKey) cityKey = sanitizeKey(props.city || props.district || "");
          }
        } catch (e) { console.warn(e); }
      }
      if (cancelled) return;
      setPickup(label || `GPS ${coords[0].toFixed(4)}, ${coords[1].toFixed(4)}`);
      if (cityKey.includes("memni") || cityKey.includes("alepe")) cityKey = "alepe";
      else if (cityKey.includes("azaguie")) cityKey = "azaguie";
      else if (cityKey.includes("abidjan") || cityKey.includes("cocody") || cityKey.includes("yopougon") || cityKey.includes("abobo") || cityKey.includes("marcory") || cityKey.includes("plateau")) cityKey = "abidjan";
      if (cityKey && SECTORS_CONFIG[cityKey]) {
        setCurrentSectorKey(cityKey);
        setIsRuralMode(SECTORS_CONFIG[cityKey].isRural);
      }
    }, () => { if (!cancelled) setInternalAlert({ type: "error", message: "GPS requis" }); }, CONFIG.GEOLOCATION_OPTIONS);
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!userPos || !destPos) return undefined;
    let cancelled = false;
    fetch(`https://router.project-osrm.org/route/v1/driving/${userPos[1]},${userPos[0]};${destPos[1]},${destPos[0]}?overview=full&geometries=geojson`)
      .then(r => r.json())
      .then(d => {
        if (cancelled) return;
        if (d.routes?.[0]) {
          setDistanceKm(d.routes[0].distance / 1000);
          setRoute(d.routes[0].geometry.coordinates.map(c => [c[1], c[0]]));
        }
      })
      .catch(() => {
        if (cancelled) return;
        const geoDistance = calculateHaversineDistance(userPos[0], userPos[1], destPos[0], destPos[1]);
        setDistanceKm(geoDistance * 1.25);
        setRoute(generateElegantCurveRoute(userPos, destPos));
      });
    return () => { cancelled = true; };
  }, [userPos, destPos]);

  const formatSuggestionLabel = (item) => {
    const main = (item.name || item.display_name?.split(",")[0] || "Lieu").trim();
    const parts = (item.display_name || "").split(",").map((s) => s.trim()).filter(Boolean);
    const skip = /côte d.?ivoire|ivory coast|^\d{4,}$/i;
    const secondaryFromParts = parts.slice(1).filter((p) => !skip.test(p) && p.toLowerCase() !== main.toLowerCase()).slice(0, 2).join(" · ");
    const secondaryPhoton = [item.street, item.district, item.city, item.suburb].filter(Boolean).filter((p) => p.toLowerCase() !== main.toLowerCase()).slice(0, 2).join(" · ");
    return { main, secondary: secondaryPhoton || secondaryFromParts };
  };

  const fetchSuggestions = async (input) => {
    if (!input || input.length < CONFIG.SUGGESTION_MIN_CHARS) { setSuggestions([]); return; }
    const reqId = ++suggestReqRef.current;
    try {
      const sectorName = currentSectorData?.name || "Abidjan";
      const biasLat = userPos?.[0] ?? CONFIG.DEFAULT_CENTER[0];
      const biasLon = userPos?.[1] ?? CONFIG.DEFAULT_CENTER[1];
      const qRaw = input.trim();
      const qEnriched = `${qRaw} ${sectorName}`;
      const photonParams = new URLSearchParams({ q: qRaw, lat: String(biasLat), lon: String(biasLon), limit: "12", lang: "fr" });
      photonParams.set("bbox", "-8.6,4.2,-2.5,10.7");
      const photonRes = await fetch(`https://photon.komoot.io/api/?${photonParams}`);
      const photonData = await photonRes.json();
      const fromPhoton = (photonData?.features || []).map((f) => {
        const p = f.properties || {};
        const [lon, lat] = f.geometry?.coordinates || [];
        const name = p.name || p.street || "Lieu";
        return { lat: String(lat), lon: String(lon), name, display_name: [name, p.street, p.district, p.city, p.country].filter(Boolean).join(", "), street: p.street, district: p.district || p.suburb, city: p.city || p.county, suburb: p.suburb };
      });
      let fromNominatim = [];
      try {
        const nomParams = new URLSearchParams({ format: "json", q: qEnriched, countrycodes: "ci", limit: "10", addressdetails: "1", "accept-language": "fr" });
        nomParams.set("viewbox", "-4.20,5.50,-3.80,5.20");
        nomParams.set("bounded", "0");
        const nomRes = await fetch(`https://nominatim.openstreetmap.org/search?${nomParams}`, { headers: { "Accept-Language": "fr" } });
        fromNominatim = await nomRes.json();
      } catch (e) { console.warn(e); }
      const seen = new Set();
      const cleaned = [];
      for (const item of [...fromPhoton, ...(fromNominatim || [])]) {
        if (!item.lat || !item.lon) continue;
        const label = formatSuggestionLabel(item);
        if (!label.main || label.main.length < 2) continue;
        const key = `${label.main}|${label.secondary}`.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        cleaned.push({ ...item, _label: label });
        if (cleaned.length >= 12) break;
      }
      if (reqId !== suggestReqRef.current) return;
      setSuggestions(cleaned);
    } catch (e) {
      console.error(e);
      if (reqId === suggestReqRef.current) setSuggestions([]);
    }
  };

  const scheduleSuggestions = (value) => {
    if (suggestTimerRef.current) clearTimeout(suggestTimerRef.current);
    if (!value || value.length < CONFIG.SUGGESTION_MIN_CHARS) {
      suggestReqRef.current += 1;
      setSuggestions([]);
      return;
    }
    suggestTimerRef.current = setTimeout(() => fetchSuggestions(value), CONFIG.DEBOUNCE_DELAY);
  };

  useEffect(() => () => { if (suggestTimerRef.current) clearTimeout(suggestTimerRef.current); }, []);

  const handleSelectSuggestion = (item) => {
    const label = item._label || formatSuggestionLabel(item);
    if (suggestTimerRef.current) clearTimeout(suggestTimerRef.current);
    suggestReqRef.current += 1;
    setDest(label.main);
    setDestPos([parseFloat(item.lat), parseFloat(item.lon)]);
    setRecenterRequest(null);
    setSuggestions([]);
    setShowSearchUI(false);
  };

  const selectRuralSector = (key) => {
    setCurrentSectorKey(key);
    setIsRuralMode(SECTORS_CONFIG[key].isRural);
    setShowSectorSelector(false);
    if (SECTORS_CONFIG[key].isRural) {
      const ruralVehicles = Object.keys(configVehicules).filter(k => configVehicules[k].isRural);
      if (ruralVehicles.length > 0) setSelectedVehicle(ruralVehicles[0]);
    } else {
      setSelectedVehicle("MotoNoStress");
      setActiveFilter("moto");
    }
  };

  const getDynamicPlaceholder = () => "Où livrer ?";

  const handleCommand = () => {
    if (!destPos) return setInternalAlert({ type: 'info', message: 'Indiquez une destination' });
    const v = configVehicules[selectedVehicle];
    if (isForThirdParty && (!thirdPartyNameInput || !thirdPartyPhoneInput)) return setInternalAlert({ type: 'warning', message: 'Veuillez remplir les infos du tiers' });
    const calculatedPrice = getPrice(selectedVehicle);
    const proposedPrice = isRuralMode ? (ruralProposedPrices[selectedVehicle] !== undefined ? ruralProposedPrices[selectedVehicle] : calculatedPrice) : (v.isArrangement && urbanNegoPrice ? parseInt(urbanNegoPrice, 10) : calculatedPrice);
    const pickupAddress = (isTiersActive && (state.departAdresse || state.pickupAddress)) ? (state.departAdresse || state.pickupAddress) : pickup;
    
    navigate("/confirmation", {
      state: {
        orderId: state.orderId || null, vendeurId: state.vendeurId || null, coursierId: state.coursierId || null,
        assignedCoursierId: state.vendeurId || state.coursierId || null, pickupAddress, departAdresse: state.departAdresse || pickupAddress,
        destination: dest, dropoffAddress: dest, targetDestination: dest,
        pickupLocation: userPos ? { lat: userPos[0], lng: userPos[1] } : null, dropoffLocation: destPos ? { lat: destPos[0], lng: destPos[1] } : null,
        distanceKm, vehicle: selectedVehicle, mode: v.mode, price: calculatedPrice, proposedPrice, estimatedPrice: calculatedPrice,
        isCompteur: false, baseFare: null, isForThirdParty, clientName: thirdPartyNameInput, clientPhone: thirdPartyPhoneInput,
        thirdPartyName: thirdPartyNameInput, thirdPartyPhone: thirdPartyPhoneInput, prefillName: thirdPartyNameInput, prefillPhone: thirdPartyPhoneInput,
        isNegoActive: isRuralMode ? (ruralProposedPrices[selectedVehicle] !== undefined && ruralProposedPrices[selectedVehicle] !== calculatedPrice) : !!v.isArrangement,
        wantArret: false, isTiersOrder: isForThirdParty, fromVendeur: isTiersFromVendeur, isTiersFromVendeur: isTiersFromVendeur, isTiersFromCoursier: isTiersFromCoursier,
      }
    });
  };

  const maskData = (value, type = "text") => {
    if (!value) return "";
    if (type === "phone") {
      const cleaned = value.toString().trim();
      if (cleaned.length <= 4) return "****";
      return `${cleaned.slice(0, 2)}****${cleaned.slice(-2)}`;
    }
    return value.toString().trim().split(" ").map((part) => (part.length > 1 ? `${part[0]}***` : part)).join(" ");
  };

  const dynamicUI = useMemo(() => {
    return Object.keys(configVehicules).filter(k => isRuralMode ? configVehicules[k].isRural : (!configVehicules[k].isRural && configVehicules[k].type === activeFilter))
      .map(k => {
        const item = configVehicules[k];
        let isDisabled = false;
        if ((k === "TaxiEco" || k === "RuralPieton") && distanceKm > 2) isDisabled = true;
        if ((k === "TaxiConfort" || k === "RuralBicyclette") && distanceKm > 4) isDisabled = true;
        return { key: k, ...item, isDisabled };
      });
  }, [configVehicules, isRuralMode, activeFilter, distanceKm]);

  const estimatedTimeMin = getEstimatedTimeMinutes();
  const floatingBottom = panelHeight + 24 + (activeCourse ? 96 : 0);

  return (
    <div
      className="client-home"
      style={{
        "--ch-header-h": `${headerHeight}px`,
        "--ch-panel-h": `${panelHeight}px`,
        "--ch-floating-bottom": `${floatingBottom}px`,
      }}
    >
      {showAssistanceModal && (
        <div className="ch-modal-overlay">
          <div className="ch-modal-card">
            <h3 className="ch-modal-title">Enregistrer l&apos;Assistance Mambo</h3>
            <p className="ch-modal-text">Pour valider votre compte et confirmer vos paiements Wave, veuillez enregistrer le contact assistance.</p>
            <button type="button" onClick={handleRegisterAssistance} className="ch-modal-btn">
              <CheckCircle2 size={16} /> ENREGISTRER LE CONTACT ASSISTANCE
            </button>
          </div>
        </div>
      )}

      {internalAlert && (
        <div className={`ch-alert ch-alert--${["error", "warning"].includes(internalAlert.type) ? internalAlert.type : "info"}`}>
          <span>{internalAlert.message}</span>
          <button type="button" onClick={() => setInternalAlert(null)} className="ch-alert-close" aria-label="Fermer"><X size={14}/></button>
        </div>
      )}

      <div className="home-header" ref={headerRef}>
         <div className="sector-pill-container">
              <button className="sector-pill-btn" onClick={() => setShowSectorSelector(!showSectorSelector)}>
                <MapPin size={14} className="ch-icon-orange" />
                <span>Secteur: <strong>{currentSectorData.name}</strong></span>
              </button>
            </div>
        <div className="current-location-badge">
          <div className="client-dot-small"></div>
          <span>{pickup}</span>
        </div>
        
        {distanceKm > 0 && (
          <div className="distance-badges-container">
            <div className="distance-badge-top"><Route size={14} /><span>{distanceKm.toFixed(1)} km</span></div>
            {estimatedTimeMin !== null && (
              <div className="distance-badge-top time-badge">
                <Clock size={14} /><span>~{estimatedTimeMin} min</span>
              </div>
            )}
          </div>
        )}
      </div>

      <SideNav isOpen={isSideNavOpen} onOpen={() => setIsSideNavOpen(true)} onClose={() => setIsSideNavOpen(false)} currentUser={currentUser} userData={userData} unreadCount={unreadCount} />

      <div className="map-fullscreen">
        {webglOk ? (
          <Map3D 
            userPos={userPos}
            destPos={destPos}
            route={route}
            drivers={onlineDrivers}
            pickupLabel={pickup} 
            destLabel={dest} 
            recenterRequest={recenterRequest} 
            controlsTopOffset={headerHeight + MAP_BTN_GAP} 
            topInset={headerHeight + 70} 
            bottomInset={panelHeight + 30 + (activeCourse ? 96 : 0)} 
          />
        ) : (
          <div className="ch-map-fallback">
            La carte nécessite WebGL. Activez l'accélération matérielle ou utilisez un autre navigateur.
          </div>
        )}
      </div>
      
      {!isMarketOpen && !showSearchUI && (
        <>
          <button
            type="button"
            onClick={() => { if (userPos) { setRecenterRequest([...userPos]); setTimeout(() => setRecenterRequest(null), 1000); } }}
            className="recenter-map-btn"
            title="Recentrer sur ma position"
          >
            <Target size={24} className="ch-icon-orange" />
          </button>

          <button
            type="button"
            onClick={() => { setIsMarketOpen(true); setIsMarketFullScreen(false); setMarketTab("marche"); }}
            className="market-image-btn"
            title="Ouvrir le marché"
          >
            <img src={boutonMarcheImg} alt="Marché" className="market-btn-img" />
          </button>
        </>
      )}

      {isMarketOpen && (
        <div className={`market-overlay-panel ${isMarketFullScreen ? "full-screen" : ""}`}>
          <div className="market-panel-inner">
            <div
              className="market-drag-zone"
              onClick={() => setIsMarketFullScreen((v) => !v)}
              onTouchStart={(e) => { touchStartYRef.current = e.touches[0].clientY; }}
              onTouchEnd={handleMarketHandleTouchEnd}
            >
              <div className="market-drag-handle" />
            </div>

            <div className="market-header">
              <div className="market-tabs">
                <button type="button" className={`market-tab ${marketTab === "marche" ? "active" : ""}`} onClick={() => setMarketTab("marche")}>Marché</button>
                <button type="button" className={`market-tab ${marketTab === "livraison" ? "active" : ""}`} onClick={() => { setMarketTab("livraison"); closeMarket(); }}>Livraison</button>
              </div>
              <div className="market-header-actions">
                <button type="button" className="market-icon-btn" onClick={() => setIsMarketFullScreen((v) => !v)} aria-label={isMarketFullScreen ? "Réduire" : "Plein écran"}>
                  {isMarketFullScreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                </button>
                <button type="button" className="market-icon-btn close" onClick={closeMarket} aria-label="Fermer"><X size={16} /></button>
              </div>
            </div>

            <div className="market-search">
              <Search size={16} className="ch-icon-muted" />
              <input type="text" placeholder="Rechercher un produit ou une boutique" value={marketQuery} onChange={(e) => setMarketQuery(e.target.value)} />
            </div>

            <div className="market-content-scroll">
              {loadingProducts ? (
                <div className="market-state"><Loader2 className="ch-spin" size={22} /> Chargement des produits…</div>
              ) : filteredProducts.length === 0 ? (
                <div className="market-state">{marketQuery ? "Aucun produit ne correspond à votre recherche." : "Aucun produit disponible pour le moment."}</div>
              ) : (
                <div className="market-grid">
                  {filteredProducts.map((p) => (
                    <div className="market-product-card" key={p.id}>
                      <div className="market-product-img">
                        {p.image ? <img src={p.image} alt={p.name} loading="lazy" /> : <span>🛍️</span>}
                      </div>
                      <div className="market-product-info">
                        <span className="market-product-name">{p.name}</span>
                        {p.boutique ? <span className="market-product-shop">{p.boutique}</span> : null}
                        <div className="market-product-bottom">
                          <span className="market-product-price">{p.price.toLocaleString()} F</span>
                          <button type="button" className="market-add-btn" onClick={() => handleAddToCart(p)} aria-label={`Ajouter ${p.name} au panier`}><Plus size={16} /></button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {showSearchUI && (
        <div className="search-overlay-modal">
          <div className="search-header">
            <input type="text" placeholder={getDynamicPlaceholder()} value={dest} onChange={(e) => { setDest(e.target.value); scheduleSuggestions(e.target.value); }} autoFocus />
            <button onClick={() => setShowSearchUI(false)}><X size={20} /></button>
          </div>
          <div className="suggestions-list">
            {suggestions.length === 0 ? (
              <p className="suggestions-empty">{dest && dest.length >= CONFIG.SUGGESTION_MIN_CHARS ? `Aucun résultat pour « ${dest} »...` : "Tapez un lieu..."}</p>
            ) : (
              suggestions.map((item, index) => {
                const label = item._label || { main: item.display_name?.split(",")[0], secondary: "" };
                return (
                  <div key={index} className="suggestion-item" onClick={() => handleSelectSuggestion(item)}>
                    <div className="suggestion-pin"><MapPin size={16} className="ch-icon-violet" /></div>
                    <div className="suggestion-text">
                      <span className="suggestion-main">{label.main}</span>
                      {label.secondary ? <span className="suggestion-sub">{label.secondary}</span> : null}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {!isMarketOpen && (
        <div className="bottom-panel-wrapper">
          <div className="bottom-panel-card" ref={bottomPanelRef}>
           

            {showSectorSelector && (
              <div className="sector-dropdown-menu">
                {Object.keys(SECTORS_CONFIG).map(secKey => (
                  <div key={secKey} className={`sector-item ${currentSectorKey === secKey ? 'active' : ''}`} onClick={() => selectRuralSector(secKey)}>
                    <img src={SECTORS_CONFIG[secKey].img} alt={SECTORS_CONFIG[secKey].name} />
                    <span>{SECTORS_CONFIG[secKey].name}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="destination-search-box" onClick={() => setShowSearchUI(true)}>
              <Search size={18} className="ch-icon-orange" />
              <span className={dest ? "dest-text-active" : "dest-placeholder"}>{dest || getDynamicPlaceholder()}</span>
            </div>

            {!isRuralMode && (
              <div className="category-filter-tabs">
                <button className={`tab-btn ${activeFilter === 'moto' ? 'active' : ''}`} onClick={() => setActiveFilter('moto')}><img src={livraisonMotoIcon} alt="Moto" className="tab-icon" /> Moto</button>
                <button className={`tab-btn ${activeFilter === 'vtc' ? 'active' : ''}`} onClick={() => setActiveFilter('vtc')}><img src={courseVtcIcon} alt="Cargo" className="tab-icon" /> Cargo</button>
                <button className={`tab-btn ${activeFilter === 'taxi' ? 'active' : ''}`} onClick={() => setActiveFilter('taxi')}><img src={taxiEcoImg} alt="Hustler" className="tab-icon" /> Hustling</button>
              </div>
            )}

            <div className="vehicles-horizontal-scroll">
              {dynamicUI.map((item) => {
                const isSelected = selectedVehicle === item.key;
                const calculatedPrice = getPrice(item.key);
                return (
                  <div key={item.key} className={`vehicle-card ${isSelected ? 'selected' : ''} ${item.isDisabled ? 'is-disabled' : ''}`} onClick={() => { if (!item.isDisabled) setSelectedVehicle(item.key); }}>
                    <img src={item.img} alt={item.mode} className="vehicle-img" />
                    <div className="vehicle-info">
                      <span className="vehicle-title">{item.mode}</span>
                      <span className="vehicle-price">
                        {item.fixedRule ? (
                          <span className="animated-price ch-price-stack">
                            <span>{calculatedPrice.toLocaleString()} F</span>
                            <span className="ch-price-note">{item.key === "MotoNoStress" ? "Max 10 km Recommandé" : item.key === "TaxiEco" || item.key === "RuralPieton" ? "Max 2km" : "Max 4km"}</span>
                          </span>
                        ) : (
                          <span className="animated-price">
                            {calculatedPrice.toLocaleString()} FCFA
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="third-party-toggle">
              <label className="toggle-label">
                <input type="checkbox" checked={isForThirdParty} onChange={(e) => setIsForThirdParty(e.target.checked)} />
                <span>Commander pour quelqu'un d'autre ?</span>
              </label>
            </div>

            {isForThirdParty && (
              <div className="third-party-inputs">
                <div className="input-with-icon">
                  <User size={14} />
                  <input type="text" placeholder="Nom du passager" value={isTiersActive ? maskData(thirdPartyNameInput, "text") : thirdPartyNameInput} onChange={(e) => { if (!isTiersActive) setThirdPartyNameInput(e.target.value); }} readOnly={isTiersActive} />
                </div>
                <div className="input-with-icon">
                  <Phone size={14} />
                  <input type="tel" placeholder="Téléphone" value={isTiersActive ? maskData(thirdPartyPhoneInput, "phone") : thirdPartyPhoneInput} onChange={(e) => { if (!isTiersActive) setThirdPartyPhoneInput(e.target.value); }} readOnly={isTiersActive} />
                </div>
              </div>
            )}

            <div className="action-button-container">
              {(isRuralMode || configVehicules[selectedVehicle]?.isArrangement) && (
                <button
                  className="nego-trigger-btn"
                  onClick={() => {
                    if (!destPos) { setInternalAlert({ type: "info", message: "Indiquez d'abord une destination" }); return; }
                    const v = configVehicules[selectedVehicle];
                    const calculatedPrice = getPrice(selectedVehicle);
                    navigate("/negociation", { 
                      state: { 
                        orderId: state.orderId || null, 
                        vendeurId: state.vendeurId || null, 
                        coursierId: state.coursierId || null, 
                        ecoPrice: calculatedPrice,  
                        price: calculatedPrice,     
                        estimatedPrice: calculatedPrice,
                        vehicle: selectedVehicle, 
                        mode: v?.mode || "Négociable", 
                        destination: dest, 
                        dropoffAddress: dest, 
                        targetDestination: dest, 
                        pickupAddress: pickup, 
                        pickupLocation: userPos ? { lat: userPos[0], lng: userPos[1] } : null, 
                        dropoffLocation: destPos ? { lat: destPos[0], lng: destPos[1] } : null, 
                        distanceKm, 
                        isForThirdParty, 
                        clientName: thirdPartyNameInput, 
                        clientPhone: thirdPartyPhoneInput, 
                        isRuralMode, 
                        currentSectorKey 
                      } 
                    });
                  }}
                >
                  <Banknote size={18} /> Proposer un tarif
                </button>
              )}

              <button className="submit-order-btn" onClick={handleCommand}>
                {configVehicules[selectedVehicle]?.isArrangement 
                  ? `Commander (${getPrice(selectedVehicle).toLocaleString()} FCFA) · Négociable`
                  : `Commander (${getPrice(selectedVehicle).toLocaleString()} FCFA)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {activeCourse && !isMarketOpen && (
        <div className="ch-course">
          <div className="ch-course-head">
            <div className="ch-course-title-group">
              <Truck className="ch-course-truck" size={18} />
              <span className="ch-course-title">Course active en cours</span>
            </div>
            <button type="button" onClick={() => navigate(`/tracking/${activeCourse.id}`)} className="ch-course-track-btn">Suivre le tracking →</button>
          </div>
          <div className="ch-course-progress">
            <div className="ch-course-progress-bar" style={{ "--ch-progress": `${getProgressPercentage(activeCourse.status)}%` }} />
          </div>
        </div>
      )}
    </div>
  );
}