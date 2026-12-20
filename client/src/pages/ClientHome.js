// src/pages/ClientHome.js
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
  limit,
  getDoc,
} from "firebase/firestore";
import {
  X,
  Target,
  Route,
  Search,
  MapPin,
  Banknote,
  User,
  Phone,
  CheckCircle2,
  Truck,
  Clock,
  Maximize2,
  Minimize2,
  Loader2,
  Plus,
} from "lucide-react";
import { onAuthStateChanged } from "firebase/auth";
import { auth, db } from "../firebase";
import { getDriverMarkerIcon } from "../utils/driverIcons";
import { toast } from "react-toastify";
import "./ClientHome.css";
import SideNav from "../components/SideNav";
import PhoneVerifyGate from "../components/PhoneVerifyGate";
import TermsGate from "../components/TermsGate";
import ParametresLivraisonModal from "../components/ParametresLivraisonModal";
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

const RURAL_LIGHT_MAX_WEIGHT_KG = 20;

const LANDMARK_ICON_RULES = [
  { keywords: ["resto", "restaurant", "grill", "garba", "allocodrome"], icon: "🍲", color: "#f97316", category: "resto" },
  { keywords: ["maquis", "bar", "buvette", "cave"], icon: "🍻", color: "#8b5cf6", category: "maquis" },
  { keywords: ["boulangerie", "patisserie", "pain"], icon: "🥖", color: "#b45309", category: "boulangerie" },
  { keywords: ["marche", "marché", "supermarche", "supermarché"], icon: "🛒", color: "#10b981", category: "marche" },
  { keywords: ["quincaillerie", "feronier", "ferronnier", "atelier", "garage", "soudeur"], icon: "🛠️", color: "#334155", category: "commerce" },
  { keywords: ["commerce", "boutique", "magasin", "depot", "dépôt", "alimentation"], icon: "🏪", color: "#ec4899", category: "commerce" },
  { keywords: ["hopital", "hôpital", "clinique", "dispensaire", "pharmacie", "sante", "santé"], icon: "🏥", color: "#ef4444", category: "sante" },
  { keywords: ["ecole", "école", "college", "collège", "lycee", "lycée", "groupe scolaire"], icon: "🎓", color: "#2563eb", category: "ecole" },
  { keywords: ["eglise", "église", "paroisse", "mosquee", "mosquée", "temple"], icon: "⛪", color: "#6366f1", category: "culte" },
  { keywords: ["carrefour", "rond-point", "rond point", "croisement"], icon: "🚦", color: "#eab308", category: "carrefour" },
  { keywords: ["poste", "mairie", "prefecture", "préfecture", "gendarmerie"], icon: "📮", color: "#f59e0b", category: "service" },
  { keywords: ["foyer", "centre culturel", "stade", "terrain"], icon: "🏛️", color: "#14b8a6", category: "public" },
  { keywords: ["etage", "étage", "immeuble", "residence", "résidence", "villa"], icon: "🏢", color: "#0284c7", category: "batiment" },
];

function resolveLandmarkMeta(landmark) {
  const norm = `${landmark?.name || ""} ${landmark?.category || ""} ${landmark?.secondary || ""}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  const matched = LANDMARK_ICON_RULES.find((rule) =>
    rule.keywords.some((kw) => norm.includes(kw.normalize("NFD").replace(/[\u0300-\u036f]/g, "")))
  );

  return {
    ...landmark,
    icon: landmark?.icon || matched?.icon || "📍",
    color: landmark?.color || matched?.color || "#6366f1",
    category: landmark?.category || matched?.category || "repere",
  };
}

const DEFAULT_MEMNI_LANDMARKS = [
  { id: "memni-obou-bar", name: "Obou bar", secondary: "Memni · Secteur Alépé", lat: 5.508333, lon: -3.741083 },
  { id: "memni-feronier", name: "Féronier", secondary: "Memni · Secteur Alépé", lat: 5.506500, lon: -3.742111 },
  { id: "memni-resto-roger", name: "Resto chez la femme de Roger", secondary: "Memni · Secteur Alépé", lat: 5.506833, lon: -3.742000 },
  { id: "memni-premier-etage", name: "Premier étage", secondary: "Memni · Secteur Alépé", lat: 5.507361, lon: -3.741944 },
  { id: "memni-premier-carrefour", name: "Premier carrefour", secondary: "Memni · Secteur Alépé", lat: 5.507722, lon: -3.741861 },
  { id: "memni-etage-assai-louis", name: "Etage - Assai Louis", secondary: "Memni · Secteur Alépé", lat: 5.508000, lon: -3.741722 },
  { id: "memni-resto-2", name: "Resto 2", secondary: "Memni · Secteur Alépé", lat: 5.508194, lon: -3.741722 },
  { id: "memni-2eme-carrefour", name: "2ème Carrefour", secondary: "Memni · Secteur Alépé", lat: 5.508528, lon: -3.741583 },
  { id: "memni-ecole-soeurs", name: "École Chez les Soeurs", secondary: "Memni · Secteur Alépé", lat: 5.510417, lon: -3.741167 },
  { id: "memni-hopital", name: "Hôpital de Memni", secondary: "Memni · Secteur Alépé", lat: 5.510694, lon: -3.741444 },
  { id: "memni-eglise", name: "Église (Paroisse Saint Joseph de Memni)", secondary: "Memni · Secteur Alépé", lat: 5.510378, lon: -3.740721 },
  { id: "memni-maquis-caviar", name: "Maquis Caviar", secondary: "Memni · Secteur Alépé", lat: 5.509556, lon: -3.741778 },
  { id: "memni-nouvelle-boulangerie", name: "Nouvelle Boulangerie", secondary: "Memni · Secteur Alépé", lat: 5.509389, lon: -3.741361 },
  { id: "memni-grand-marche", name: "Grand Marché de Memni", secondary: "Memni · Secteur Alépé", lat: 5.511944, lon: -3.740694 },
  { id: "memni-foyer", name: "Le Foyer", secondary: "Memni · Secteur Alépé", lat: 5.511944, lon: -3.740694 },
  { id: "memni-poste", name: "La Poste", secondary: "Memni · Secteur Alépé", lat: 5.511944, lon: -3.740389 },
  { id: "memni-quincaillerie-anicet", name: "Quincaillerie Chez ANICET", secondary: "Memni · Secteur Alépé", lat: 5.511583, lon: -3.740278 },
].map(resolveLandmarkMeta);

const MEMNI_LANDMARKS = (() => {
  try {
    const raw = process.env.REACT_APP_MEMNI_LANDMARKS;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map(resolveLandmarkMeta);
      }
    }
  } catch (err) {
    console.warn("REACT_APP_MEMNI_LANDMARKS invalide dans .env :", err);
  }
  return DEFAULT_MEMNI_LANDMARKS;
})();

const CONFIG = {
  DEFAULT_CENTER: [5.348, -4.03],
  DEFAULT_ZOOM: 15.2,
  DEFAULT_PITCH: 65,
  SUGGESTION_MIN_CHARS: 3,
  DEBOUNCE_DELAY: 450,
  GEOLOCATION_OPTIONS: { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
};

const ADMIN_PHONE = "0778073456";

const SECTORS_CONFIG = {
  abidjan: { name: "ABIDJAN", img: abidjanIllustration, isRural: false, dbRole: "livreur", domain: "mambo.ci", redirect: "/client-home" },
  alepe: { name: "MEMNI/ALÉPÉ", img: alepeIllustration, isRural: true, dbRole: "livreur-externe", domain: "mambo-alepe.ci", redirect: "/livreur-secteur/alepe" },
  azaguie: { name: "AZAGUIÉ", img: azaguieIllustration, isRural: true, dbRole: "livreur-externe", domain: "mambo-azaguie.ci", redirect: "/livreur-secteur/azaguie" },
  agboville: { name: "AGBOVILLE", img: agbovilleIllustration, isRural: true, dbRole: "livreur-externe", domain: "mambo-agboville.ci", redirect: "/livreur-secteur/agboville" },
  adzope: { name: "ADZOPÉ", img: adzopeIllustration, isRural: true, dbRole: "livreur-externe", domain: "mambo-adzope.ci", redirect: "/livreur-secteur/adzope" },
  dabou: { name: "DABOU", img: dabouIllustration, isRural: true, dbRole: "livreur-externe", domain: "mambo-dabou.ci", redirect: "/livreur-secteur/dabou" },
  jacqueville: { name: "JACQUEVILLE", img: jacquevilleIllustration, isRural: true, dbRole: "livreur-externe", domain: "mambo-jacqueville.ci", redirect: "/livreur-secteur/jacqueville" },
};

const RURAL_AREA_KEYWORDS = ["memni", "alepe", "alepé", "azaguie", "agboville", "adzope", "dabou", "jacqueville"];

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
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function generateDirectSegmentRoute(p1, p2) {
  if (!Array.isArray(p1) || !Array.isArray(p2)) return [];
  return [p1, p2];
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

// Écran large (PC / tablette paysage) : formulaire en colonne de gauche, carte à droite
function useIsDesktop(query = "(min-width: 1024px)") {
  const get = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query).matches : false);
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const mq = window.matchMedia(query);
    const onChange = (e) => setMatches(e.matches);
    setMatches(mq.matches);
    if (mq.addEventListener) mq.addEventListener("change", onChange);
    else mq.addListener(onChange);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener("change", onChange);
      else mq.removeListener(onChange);
    };
  }, [query]);
  return matches;
}

export default function ClientHome() {
  const navigate = useNavigate();
  const location = useLocation();
  const state = useMemo(() => location.state || {}, [location.state]);

  const [marketProducts, setMarketProducts] = useState([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [authUid, setAuthUid] = useState(() => auth.currentUser?.uid || null);
  const [userData, setUserData] = useState(null);
  const [isSideNavOpen, setIsSideNavOpen] = useState(false);
  const [unreadCount] = useState(0);
  const [userPos, setUserPos] = useState(null);
  const [recenterRequest, setRecenterRequest] = useState(null);
  const [pickup, setPickup] = useState("Localisation en cours...");
  const [dest, setDest] = useState(
    state.targetDestination ||
      state.targetAddress ||
      state.dropoffAddress ||
      state.destination ||
      ""
  );
  const [destPos, setDestPos] = useState(() => {
    const loc = state.dropoffLocation || state.destinationCoords;
    if (Array.isArray(loc) && loc.length >= 2) {
      const lat = Number(loc[0]);
      const lng = Number(loc[1]);
      if (Number.isFinite(lat) && Number.isFinite(lng)) return [lat, lng];
    }
    if (loc && typeof loc === "object" && loc.lat != null && loc.lng != null) {
      const lat = Number(loc.lat);
      const lng = Number(loc.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) return [lat, lng];
    }
    return null;
  });
  const [featuredLandmarkId, setFeaturedLandmarkId] = useState(null);
  const [route, setRoute] = useState([]);
  const [distanceKm, setDistanceKm] = useState(0);
  const [activeFilter, setActiveFilter] = useState("moto");
  const [selectedVehicle, setSelectedVehicle] = useState("MotoNoStress");
  const [onlineDrivers, setOnlineDrivers] = useState([]);

  const [isDeliveryParamsOpen, setIsDeliveryParamsOpen] = useState(false);
  const [deliveryParams, setDeliveryParams] = useState(() => {
    const initialWeight = Number(state.weightKg ?? state.deliveryParams?.weightKg ?? 5);
    const safeWeight = Number.isFinite(initialWeight) && initialWeight > 0 ? initialWeight : 5;
    return {
      weightKg: safeWeight,
      lengthCm: 35,
      widthCm: 35,
      heightCm: 25,
      isWithinLimits: safeWeight <= RURAL_LIGHT_MAX_WEIGHT_KG,
      notes: "",
    };
  });

  const [webglOk] = useState(() => hasWebGL());

  const headerRef = useRef(null);
  const bottomPanelRef = useRef(null);
  const lastWeightToastRef = useRef("");

  const [isMarketOpen, setIsMarketOpen] = useState(false);
  const [isMarketFullScreen, setIsMarketFullScreen] = useState(false);
  const [marketTab, setMarketTab] = useState("marche");
  const [marketQuery, setMarketQuery] = useState("");
  const cartCtx = useCart() || {};
  const productsLoadedRef = useRef(false);
  const touchStartYRef = useRef(null);
  const suggestTimerRef = useRef(null);
  const suggestReqRef = useRef(0);

  const isDesktop = useIsDesktop();
  const headerHeight = useElementHeight(headerRef, 64);
  const panelHeight = useElementHeight(bottomPanelRef, 320, isMarketOpen);

  const [isRuralMode, setIsRuralMode] = useState(false);
  const [currentSectorKey, setCurrentSectorKey] = useState("abidjan");
  const [showSectorSelector, setShowSectorSelector] = useState(false);
  const [showSearchUI, setShowSearchUI] = useState(false);
  const [searchTargetField, setSearchTargetField] = useState("dest");
  const [suggestions, setSuggestions] = useState([]);

  const [ruralProposedPrices] = useState({});
  const [urbanNegoPrice, setUrbanNegoPrice] = useState("");

  const [showAssistanceModal, setShowAssistanceModal] = useState(false);
  const [activeCourse, setActiveCourse] = useState(null);

  const isTiersFromVendeur = !!state.isTiersOrder || !!state.fromVendeur || !!state.vendeurId;
  const isTiersFromCoursier = !!state.isTiersFromCoursier || !!state.fromCoursier || !!state.coursierId;
  const isTiersActive = isTiersFromVendeur || isTiersFromCoursier;

  const [isForThirdParty, setIsForThirdParty] = useState(isTiersActive);
  const [thirdPartyNameInput, setThirdPartyNameInput] = useState(
    state.prefillName || state.clientName || state.nomClient || state.nom || ""
  );
  const [thirdPartyPhoneInput, setThirdPartyPhoneInput] = useState(
    state.prefillPhone || state.telephone || state.clientPhone || state.telephoneClient || ""
  );
  const [thirdPartyPickup, setThirdPartyPickup] = useState(
    state.departAdresse || state.pickupAddress || ""
  );
  const [thirdPartyPickupPos, setThirdPartyPickupPos] = useState(() => {
    const pLoc = state.pickupLocation;
    if (pLoc && typeof pLoc === "object" && pLoc.lat != null && pLoc.lng != null) {
      const lat = Number(pLoc.lat);
      const lng = Number(pLoc.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) return [lat, lng];
    }
    return null;
  });

  const [internalAlert, setInternalAlert] = useState(null);

  const isCustomThirdPartyPickup = isForThirdParty && !isTiersActive;
  const effectivePickupPos = useMemo(() => {
    if (isCustomThirdPartyPickup && thirdPartyPickupPos) return thirdPartyPickupPos;
    if (isTiersActive && thirdPartyPickupPos) return thirdPartyPickupPos;
    return userPos;
  }, [isCustomThirdPartyPickup, isTiersActive, thirdPartyPickupPos, userPos]);

  const effectivePickupLabel = useMemo(() => {
    if (isCustomThirdPartyPickup && thirdPartyPickup.trim()) return thirdPartyPickup.trim();
    if (isTiersActive && thirdPartyPickup.trim()) return thirdPartyPickup.trim();
    return pickup;
  }, [isCustomThirdPartyPickup, isTiersActive, thirdPartyPickup, pickup]);

  const enrichedLandmarks = useMemo(() => {
    if (!isRuralMode) return [];
    return MEMNI_LANDMARKS.map((lm) => {
      const matchesDest =
        Array.isArray(destPos) &&
        Math.abs(lm.lat - destPos[0]) < 0.0002 &&
        Math.abs(lm.lon - destPos[1]) < 0.0002;
      const matchesPickup =
        Array.isArray(effectivePickupPos) &&
        Math.abs(lm.lat - effectivePickupPos[0]) < 0.0002 &&
        Math.abs(lm.lon - effectivePickupPos[1]) < 0.0002;
      const isSelected = featuredLandmarkId === lm.id || matchesDest || matchesPickup;
      return {
        ...lm,
        isSelected,
        showLabel: isSelected,
        compactDot: !isSelected,
        dotRadius: isSelected ? 8 : 5,
        isFeatured: isSelected,
        abovePanel: isSelected,
      };
    });
  }, [isRuralMode, destPos, effectivePickupPos, featuredLandmarkId]);

  const configVehicules = useMemo(
    () => ({
      MotoNoStress: { base: 1000, km: 0, img: motoNoStressImg, type: "moto", mode: "NoStress/24h", isRural: false, fixedRule: true, fixedPrice: 1000, minPrice: 1000 },
      Moto: { base: 400, km: 100, img: motoImg, type: "moto", mode: "Standard/3h", isRural: false },
      MotoChap: { base: 700, km: 210, img: motoChapImg, type: "moto", mode: "Chap/15 min", isRural: false },
      VtcEco: { base: 2500, km: 250, img: carEcoImg, type: "vtc", mode: "Cargo mini", isRural: false },
      VtcConfort: { base: 3500, km: 500, img: carConfortImg, type: "vtc", mode: "Cargo", isRural: false },
      VtcSuv: { base: 4500, km: 750, img: carSuvImg, type: "vtc", mode: "Camion", isRural: false },
      TaxiEco: { base: 500, km: 0, img: taxiEcoImg, type: "taxi", mode: "Piéton", isRural: false, fixedRule: true, maxDist: 2, fixedPrice: 500 },
      TaxiConfort: { base: 500, km: 0, img: taxiConfortImg, type: "taxi", mode: "Bicyclette", isRural: false, fixedRule: true, maxDist: 4, fixedPrice: 500 },
      TaxiArrangement: { base: 1000, km: 250, img: taxiArrangementImg, type: "taxi", mode: "Négociable", isArrangement: true, minPrice: 2000, isRural: false },
      moto: { base: 500, km: 200, img: imgMoto, type: "moto", mode: "Moto", isRural: true, minWeightKg: RURAL_LIGHT_MAX_WEIGHT_KG },
      saloni: { base: 500, km: 150, img: imgSaloni, type: "vtc", mode: "Saloni", isRural: true, minWeightKg: RURAL_LIGHT_MAX_WEIGHT_KG },
      antara: { base: 2000, km: 500, img: imgAntara, type: "vtc", mode: "Antara", isRural: true, minWeightKg: RURAL_LIGHT_MAX_WEIGHT_KG },
      vtc: { base: 500, km: 250, img: imgVtc, type: "vtc", mode: "VTC Rural", isRural: true, minWeightKg: RURAL_LIGHT_MAX_WEIGHT_KG },
      RuralPieton: { base: 200, km: 0, img: taxiEcoImg, type: "taxi", mode: "Piéton", isRural: true, fixedRule: true, maxWeightKg: RURAL_LIGHT_MAX_WEIGHT_KG, fixedPrice: 200 },
      RuralBicyclette: { base: 300, km: 0, img: taxiConfortImg, type: "taxi", mode: "Bicyclette", isRural: true, fixedRule: true, maxWeightKg: RURAL_LIGHT_MAX_WEIGHT_KG, fixedPrice: 300 },
    }),
    []
  );

  const currentSectorData = useMemo(() => {
    return SECTORS_CONFIG[currentSectorKey] || SECTORS_CONFIG.abidjan;
  }, [currentSectorKey]);

  const sanitizeKey = useCallback(
    (str) =>
      String(str || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim(),
    []
  );

  const isRuralPlaceText = useCallback(
    (val = "") => {
      const n = sanitizeKey(val);
      if (!n) return false;
      return RURAL_AREA_KEYWORDS.some((k) => n.includes(sanitizeKey(k)));
    },
    [sanitizeKey]
  );

  const isRuralDeliveryFlow = useMemo(() => {
    return isRuralMode || isRuralPlaceText(dest) || isRuralPlaceText(thirdPartyPickup);
  }, [isRuralMode, dest, thirdPartyPickup, isRuralPlaceText]);

  const isVendorRuralToRuralThirdParty = useMemo(() => {
    return (isTiersFromVendeur || isForThirdParty) && isRuralDeliveryFlow;
  }, [isTiersFromVendeur, isForThirdParty, isRuralDeliveryFlow]);

  const currentPackageWeightKg = Number(deliveryParams.weightKg) || 0;
  const exceedsRuralLightWeightLimit = currentPackageWeightKg > RURAL_LIGHT_MAX_WEIGHT_KG;

  const isOutOfRangeForRural = useMemo(() => {
    const isRural =
      isRuralMode ||
      (effectivePickupLabel || "").toLowerCase().includes("memni") ||
      (state.departAdresse || "").toLowerCase().includes("memni");
    const isLightRuralVehicle = selectedVehicle === "RuralPieton" || selectedVehicle === "RuralBicyclette";
    if (!isRural || !isLightRuralVehicle) return false;
    if (isVendorRuralToRuralThirdParty) {
      return exceedsRuralLightWeightLimit;
    }
    return distanceKm > 5 || exceedsRuralLightWeightLimit;
  }, [
    distanceKm,
    isRuralMode,
    effectivePickupLabel,
    state,
    selectedVehicle,
    isVendorRuralToRuralThirdParty,
    exceedsRuralLightWeightLimit,
  ]);

  const similarLocalProducts = useMemo(() => {
    if (!isOutOfRangeForRural) return [];
    const searchTerm = (state.productName || state.itemTitle || dest || "").toLowerCase();
    if (!searchTerm) return [];
    return marketProducts
      .filter((p) => {
        const pName = (p.nom || p.name || "").toLowerCase();
        return pName.includes(searchTerm) || searchTerm.includes(pName);
      })
      .slice(0, 3);
  }, [isOutOfRangeForRural, state, dest, marketProducts]);

  useEffect(() => {
    const isLightRuralVehicle = selectedVehicle === "RuralPieton" || selectedVehicle === "RuralBicyclette";

    if (isRuralMode && isLightRuralVehicle && exceedsRuralLightWeightLimit) {
      setSelectedVehicle("moto");
      const toastKey = `heavy-${currentPackageWeightKg}`;
      if (lastWeightToastRef.current !== toastKey) {
        lastWeightToastRef.current = toastKey;
        toast.info(`Poids supérieur à ${RURAL_LIGHT_MAX_WEIGHT_KG} kg : passage automatique à la moto.`, {
          autoClose: 3500,
        });
      }
      return;
    }

    if (isRuralMode && !isVendorRuralToRuralThirdParty && distanceKm > 5 && isLightRuralVehicle) {
      setSelectedVehicle("moto");
      const toastKey = `dist-${Math.round(distanceKm)}`;
      if (lastWeightToastRef.current !== toastKey) {
        lastWeightToastRef.current = toastKey;
        toast.info("Distance supérieure à 5 km en zone rurale : passage automatique à la moto.", {
          autoClose: 3500,
        });
      }
      return;
    }

    if (
      isRuralMode &&
      isVendorRuralToRuralThirdParty &&
      !exceedsRuralLightWeightLimit &&
      !isLightRuralVehicle
    ) {
      setSelectedVehicle("RuralPieton");
    }
  }, [
    distanceKm,
    isRuralMode,
    selectedVehicle,
    exceedsRuralLightWeightLimit,
    isVendorRuralToRuralThirdParty,
    currentPackageWeightKg,
  ]);

  const getEstimatedTimeMinutes = useCallback(() => {
    if (distanceKm <= 0) return null;
    const vId = selectedVehicle;
    if (vId.includes("Vtc") || vId === "VtcEco" || vId === "VtcConfort" || vId === "VtcSuv" || vId === "antara" || vId === "saloni") {
      return Math.max(2, Math.round((distanceKm / 50) * 60));
    }
    if (vId.includes("Moto") || vId === "moto" || vId === "MotoChap" || vId === "MotoNoStress") {
      return Math.max(3, Math.round((distanceKm / 20) * 60));
    }
    if (vId === "TaxiConfort" || vId === "RuralBicyclette") {
      return Math.max(4, Math.round((distanceKm / 12) * 60));
    }
    if (vId === "TaxiEco" || vId === "RuralPieton") {
      return Math.max(5, Math.round((distanceKm / 5) * 60));
    }
    return Math.max(3, Math.round((distanceKm / 20) * 60));
  }, [distanceKm, selectedVehicle]);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, async (u) => {
      setAuthUid(u?.uid || null);
      setCurrentUser(u);
      if (u) {
        try {
          const userSnap = await getDoc(doc(db, "users", u.uid));
          if (userSnap.exists()) setUserData(userSnap.data());
        } catch (err) {
          console.error("Erreur chargement profil:", err);
        }
      } else {
        setUserData(null);
      }
    });
    return () => unsubAuth();
  }, []);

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
    if (!authUid) {
      setActiveCourse(null);
      return undefined;
    }
    const q = query(
      collection(db, "courses"),
      where("clientId", "==", authUid),
      where("status", "in", ["accepted", "arrived_at_pickup", "ready_for_pickup", "in_transit"])
    );
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        if (!snapshot.empty) {
          const docData = snapshot.docs[0];
          setActiveCourse({ id: docData.id, ...docData.data() });
        } else {
          setActiveCourse(null);
        }
      },
      (err) => console.warn("Course active:", err)
    );
    return () => unsub();
  }, [authUid]);

  const getProgressPercentage = (status) => {
    switch (status) {
      case "accepted":
        return 25;
      case "arrived_at_pickup":
        return 50;
      case "ready_for_pickup":
        return 75;
      case "in_transit":
        return 90;
      default:
        return 10;
    }
  };

  const getPrice = useCallback(
    (vId) => {
      const v = configVehicules[vId];
      if (!v) return 0;
      if (v.fixedRule) return v.fixedPrice || v.base || 500;

      if (v.isArrangement || isRuralMode) {
        if (ruralProposedPrices[vId] !== undefined) return ruralProposedPrices[vId];
        if (urbanNegoPrice && parseInt(urbanNegoPrice, 10) > 0) return parseInt(urbanNegoPrice, 10);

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
    },
    [configVehicules, distanceKm, urbanNegoPrice, isRuralMode, ruralProposedPrices]
  );

  useEffect(() => {
    if (!isRuralMode && configVehicules[selectedVehicle]?.isArrangement && !urbanNegoPrice) {
      const baseCalculatedPrice = getPrice(selectedVehicle);
      if (baseCalculatedPrice > 0) {
        setUrbanNegoPrice(String(baseCalculatedPrice));
      }
    }
  }, [selectedVehicle, isRuralMode, getPrice, configVehicules, urbanNegoPrice]);

  const geocodeDestinationText = useCallback(
    async (textValue) => {
      const clean = (textValue || "").trim();
      if (!clean) return null;

      const localLandmark = MEMNI_LANDMARKS.find(
        (m) =>
          sanitizeKey(m.name).includes(sanitizeKey(clean)) || sanitizeKey(clean).includes(sanitizeKey(m.name))
      );
      if (localLandmark) {
        const coords = [Number(localLandmark.lat), Number(localLandmark.lon)];
        setDestPos(coords);
        setFeaturedLandmarkId(localLandmark.id);
        return coords;
      }

      try {
        const sectorName = currentSectorData?.name || "Abidjan";
        const queryText = `${clean} ${sectorName} Côte d'Ivoire`;
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&countrycodes=ci&limit=1&q=${encodeURIComponent(
            queryText
          )}`,
          { headers: { "Accept-Language": "fr" } }
        );
        const data = await res.json();
        if (data?.[0]) {
          const lat = parseFloat(data[0].lat);
          const lon = parseFloat(data[0].lon);
          if (Number.isFinite(lat) && Number.isFinite(lon)) {
            const coords = [lat, lon];
            setDestPos(coords);
            return coords;
          }
        }
      } catch (e) {
        console.warn("Géocodage destination:", e);
      }
      return null;
    },
    [currentSectorData, sanitizeKey]
  );

  useEffect(() => {
    if (!dest || !dest.trim() || destPos) return undefined;
    let cancelled = false;
    (async () => {
      const coords = await geocodeDestinationText(dest);
      if (cancelled && coords) setDestPos(null);
    })();
    return () => {
      cancelled = true;
    };
  }, [dest, destPos, geocodeDestinationText]);

  useEffect(() => {
    if (isTiersActive && !isRuralMode && !isRuralDeliveryFlow) {
      setSelectedVehicle((prev) => (prev === "MotoNoStress" ? prev : "MotoNoStress"));
      setActiveFilter((prev) => (prev === "moto" ? prev : "moto"));
    }
  }, [isTiersActive, isRuralMode, isRuralDeliveryFlow]);

  useEffect(() => {
    if (!authUid) {
      setOnlineDrivers([]);
      return undefined;
    }
    let isMounted = true;
    const q = query(
      collection(db, "users"),
      where("isOnline", "==", true),
      where("role", "in", ["livreur", "livreur-externe", "livreur_externe", "livreur-interne"])
    );

    const unsubDrivers = onSnapshot(
      q,
      (snapshot) => {
        if (!isMounted) return;
        const driversList = snapshot.docs
          .map((d) => {
            const data = d.data();
            const coords = extractDriverCoords(data);
            if (!coords || !Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) return null;
            return {
              id: d.id,
              lat: coords[0],
              lng: coords[1],
              iconUrl: getDriverMarkerIcon(data.typeVehicule || data.vehicleType, data.modeVtc),
              rotation: Number(data.rotation) || 0,
              isFeatured: true,
              abovePanel: true,
            };
          })
          .filter(Boolean);
        setOnlineDrivers(driversList);
      },
      (err) => console.warn("Livreurs en ligne:", err)
    );

    return () => {
      isMounted = false;
      unsubDrivers();
    };
  }, [authUid]);

  const handleRegisterAssistance = async () => {
    const text = encodeURIComponent("Client MAMBO : Enregistrement Assistance");
    window.open(`https://wa.me/225${ADMIN_PHONE}?text=${text}`, "_blank");
    if (currentUser) {
      try {
        await updateDoc(doc(db, "users", currentUser.uid), { contactSaved: true, updatedAt: serverTimestamp() });
        setUserData((prev) => (prev ? { ...prev, contactSaved: true } : prev));
      } catch (err) {
        console.warn(err);
      }
    }
    setShowAssistanceModal(false);
    toast.success("Redirection vers WhatsApp...");
  };

  const detectSectorFromText = useCallback(
    (text) => {
      const key = sanitizeKey(text || "");
      if (!key) return null;
      if (key.includes("memni") || key.includes("alepe")) return "alepe";
      if (key.includes("azaguie")) return "azaguie";
      if (key.includes("agboville")) return "agboville";
      if (key.includes("adzope")) return "adzope";
      if (key.includes("dabou")) return "dabou";
      if (key.includes("jacqueville")) return "jacqueville";
      if (
        key.includes("abidjan") ||
        key.includes("cocody") ||
        key.includes("yopougon") ||
        key.includes("abobo") ||
        key.includes("marcory") ||
        key.includes("plateau") ||
        key.includes("treichville") ||
        key.includes("koumassi") ||
        key.includes("port-bouet") ||
        key.includes("adjame") ||
        key.includes("attecoube") ||
        key.includes("bingerville") ||
        key.includes("songon") ||
        key.includes("anyama")
      ) {
        return "abidjan";
      }
      return null;
    },
    [sanitizeKey]
  );

  const applySectorAutomatically = useCallback(
    (sectorKey) => {
      if (!sectorKey || !SECTORS_CONFIG[sectorKey]) return;
      setCurrentSectorKey(sectorKey);
      const rural = SECTORS_CONFIG[sectorKey].isRural;
      setIsRuralMode(rural);
      if (rural) {
        setSelectedVehicle((prev) => {
          if (configVehicules[prev]?.isRural) return prev;
          return currentPackageWeightKg <= RURAL_LIGHT_MAX_WEIGHT_KG ? "RuralPieton" : "moto";
        });
      } else {
        setFeaturedLandmarkId(null);
        setSelectedVehicle((prev) => (configVehicules[prev] && !configVehicules[prev].isRural ? prev : "MotoNoStress"));
        setActiveFilter("moto");
      }
    },
    [configVehicules, currentPackageWeightKg]
  );

  const buildPickupLabel = (addr, displayName) => {
    if (!addr && !displayName) return null;
    const a = addr || {};
    const parts = [
      a.road || a.pedestrian || a.path || a.residential || a.neighbourhood,
      a.suburb || a.quarter || a.city_district || a.village || a.town,
      a.city || a.municipality || a.county,
    ].filter(Boolean);
    if (parts.length > 0) {
      const unique = [];
      for (const p of parts) {
        if (!unique.some((u) => u.toLowerCase() === p.toLowerCase())) unique.push(p);
      }
      return unique.slice(0, 2).join(", ");
    }
    if (displayName) {
      return displayName
        .split(",")
        .slice(0, 2)
        .map((s) => s.trim())
        .join(", ");
    }
    return null;
  };

  useEffect(() => {
    let cancelled = false;
    if (!navigator.geolocation) {
      setPickup("Abidjan");
      setCurrentSectorKey("abidjan");
      setIsRuralMode(false);
      return undefined;
    }
    navigator.geolocation.getCurrentPosition(
      async (p) => {
        const coords = [p.coords.latitude, p.coords.longitude];
        if (cancelled) return;
        setUserPos(coords);
        let label = null;
        let cityKey = "";
        try {
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${coords[0]}&lon=${coords[1]}&zoom=18&addressdetails=1&accept-language=fr`,
            { headers: { "Accept-Language": "fr" } }
          );
          if (res.ok) {
            const d = await res.json();
            label = buildPickupLabel(d.address, d.display_name);
            cityKey = sanitizeKey(d.address?.town || d.address?.village || d.address?.city || d.address?.suburb || "");
          }
        } catch (e) {
          console.warn(e);
        }
        if (!label) {
          try {
            const pr = await fetch(`https://photon.komoot.io/reverse?lat=${coords[0]}&lon=${coords[1]}&lang=fr`);
            if (pr.ok) {
              const pd = await pr.json();
              const feat = pd?.features?.[0];
              const props = feat?.properties || {};
              const unique = [];
              for (const x of [props.name, props.street, props.district, props.city].filter(Boolean)) {
                if (!unique.some((u) => u.toLowerCase() === x.toLowerCase())) unique.push(x);
              }
              label = unique.slice(0, 2).join(", ") || null;
              if (!cityKey) cityKey = sanitizeKey(props.city || props.district || "");
            }
          } catch (e) {
            console.warn(e);
          }
        }
        if (cancelled) return;
        setPickup(label || `Abidjan (${coords[0].toFixed(4)}, ${coords[1].toFixed(4)})`);
        if (cityKey.includes("memni") || cityKey.includes("alepe")) cityKey = "alepe";
        else if (cityKey.includes("azaguie")) cityKey = "azaguie";
        else cityKey = "abidjan";

        if (cityKey && SECTORS_CONFIG[cityKey]) {
          setCurrentSectorKey(cityKey);
          setIsRuralMode(SECTORS_CONFIG[cityKey].isRural);
        }
      },
      () => {
        if (!cancelled) {
          setPickup("Abidjan");
          setCurrentSectorKey("abidjan");
          setIsRuralMode(false);
        }
      },
      CONFIG.GEOLOCATION_OPTIONS
    );
    return () => {
      cancelled = true;
    };
  }, [sanitizeKey]);

  useEffect(() => {
    if (!effectivePickupPos || !destPos) {
      setRoute([]);
      setDistanceKm(0);
      return undefined;
    }
    let cancelled = false;
    fetch(
      `https://router.project-osrm.org/route/v1/driving/${effectivePickupPos[1]},${effectivePickupPos[0]};${destPos[1]},${destPos[0]}?overview=full&geometries=geojson`
    )
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        if (d.routes?.[0]) {
          setDistanceKm(d.routes[0].distance / 1000);
          setRoute(d.routes[0].geometry.coordinates.map((c) => [c[1], c[0]]));
        } else {
          const geoDistance = calculateHaversineDistance(
            effectivePickupPos[0],
            effectivePickupPos[1],
            destPos[0],
            destPos[1]
          );
          setDistanceKm(geoDistance * 1.2);
          setRoute(generateDirectSegmentRoute(effectivePickupPos, destPos));
        }
      })
      .catch(() => {
        if (cancelled) return;
        const geoDistance = calculateHaversineDistance(
          effectivePickupPos[0],
          effectivePickupPos[1],
          destPos[0],
          destPos[1]
        );
        setDistanceKm(geoDistance * 1.2);
        setRoute(generateDirectSegmentRoute(effectivePickupPos, destPos));
      });
    return () => {
      cancelled = true;
    };
  }, [effectivePickupPos, destPos]);

  const formatSuggestionLabel = (item) => {
    const main = (item.name || item.display_name?.split(",")[0] || "Lieu").trim();
    const parts = (item.display_name || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const skip = /côte d.?ivoire|ivory coast|^\d{4,}$/i;
    const secondaryFromParts = parts
      .slice(1)
      .filter((p) => !skip.test(p) && p.toLowerCase() !== main.toLowerCase())
      .slice(0, 2)
      .join(" · ");
    const secondaryPhoton = [item.street, item.district, item.city, item.suburb]
      .filter(Boolean)
      .filter((p) => p.toLowerCase() !== main.toLowerCase())
      .slice(0, 2)
      .join(" · ");
    return { main, secondary: secondaryPhoton || secondaryFromParts };
  };

  const getMemniLocalSuggestions = useCallback(
    (input = "") => {
      if (!isRuralMode && currentSectorKey !== "alepe" && !isRuralPlaceText(input)) return [];
      const qNorm = sanitizeKey(input);
      const isMemniContext =
        currentSectorKey === "alepe" ||
        qNorm.includes("memni") ||
        sanitizeKey(effectivePickupLabel || "").includes("memni") ||
        sanitizeKey(thirdPartyPickup || "").includes("memni") ||
        sanitizeKey(dest || "").includes("memni") ||
        isCustomThirdPartyPickup;

      return MEMNI_LANDMARKS.filter((m) => {
        if (!qNorm) return isMemniContext;
        const nameNorm = sanitizeKey(m.name);
        const secNorm = sanitizeKey(m.secondary);
        const catNorm = sanitizeKey(m.category || "");
        return (
          nameNorm.includes(qNorm) ||
          secNorm.includes(qNorm) ||
          catNorm.includes(qNorm) ||
          (isMemniContext && qNorm === "memni")
        );
      }).map((m) => {
        const meta = resolveLandmarkMeta(m);
        return {
          id: meta.id,
          lat: String(meta.lat),
          lon: String(meta.lon),
          name: meta.name,
          icon: meta.icon,
          color: meta.color,
          category: meta.category,
          display_name: `${meta.name}, ${meta.secondary}, Côte d'Ivoire`,
          _label: { main: meta.name, secondary: meta.secondary },
          isLocalLandmark: true,
        };
      });
    },
    [isRuralMode, currentSectorKey, effectivePickupLabel, thirdPartyPickup, dest, isCustomThirdPartyPickup, sanitizeKey, isRuralPlaceText]
  );

  const fetchSuggestions = async (input) => {
    const localMatches = getMemniLocalSuggestions(input);
    if (!input || input.length < CONFIG.SUGGESTION_MIN_CHARS) {
      setSuggestions(localMatches);
      return;
    }
    const reqId = ++suggestReqRef.current;
    try {
      const sectorName = currentSectorData?.name || "Abidjan";
      const biasLat = effectivePickupPos?.[0] ?? CONFIG.DEFAULT_CENTER[0];
      const biasLon = effectivePickupPos?.[1] ?? CONFIG.DEFAULT_CENTER[1];
      const qRaw = input.trim();
      const qEnriched = `${qRaw} ${sectorName}`;
      const photonParams = new URLSearchParams({
        q: qRaw,
        lat: String(biasLat),
        lon: String(biasLon),
        limit: "12",
        lang: "fr",
      });
      photonParams.set("bbox", "-8.6,4.2,-2.5,10.7");
      const photonRes = await fetch(`https://photon.komoot.io/api/?${photonParams}`);
      const photonData = await photonRes.json();
      const fromPhoton = (photonData?.features || []).map((f) => {
        const p = f.properties || {};
        const [lon, lat] = f.geometry?.coordinates || [];
        const name = p.name || p.street || "Lieu";
        return {
          lat: String(lat),
          lon: String(lon),
          name,
          display_name: [name, p.street, p.district, p.city, p.country].filter(Boolean).join(", "),
          street: p.street,
          district: p.district || p.suburb,
          city: p.city || p.county,
          suburb: p.suburb,
        };
      });
      let fromNominatim = [];
      try {
        const nomParams = new URLSearchParams({
          format: "json",
          q: qEnriched,
          countrycodes: "ci",
          limit: "10",
          addressdetails: "1",
          "accept-language": "fr",
        });
        nomParams.set("viewbox", "-4.20,5.50,-3.80,5.20");
        nomParams.set("bounded", "0");
        const nomRes = await fetch(`https://nominatim.openstreetmap.org/search?${nomParams}`, {
          headers: { "Accept-Language": "fr" },
        });
        fromNominatim = await nomRes.json();
      } catch (e) {
        console.warn(e);
      }
      const seen = new Set();
      const cleaned = [];
      for (const item of [...localMatches, ...fromPhoton, ...(fromNominatim || [])]) {
        if (!item.lat || !item.lon) continue;
        const label = item._label || formatSuggestionLabel(item);
        if (!label.main || label.main.length < 2) continue;
        const key = `${label.main}|${label.secondary}`.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const autoMeta = resolveLandmarkMeta({
          name: label.main,
          secondary: label.secondary,
          icon: item.icon,
          color: item.color,
          category: item.category,
        });
        cleaned.push({
          ...item,
          icon: autoMeta.icon,
          color: autoMeta.color,
          category: autoMeta.category,
          _label: label,
        });
        if (cleaned.length >= 17) break;
      }
      if (reqId !== suggestReqRef.current) return;
      setSuggestions(cleaned);
    } catch (e) {
      console.error(e);
      if (reqId === suggestReqRef.current) setSuggestions(localMatches);
    }
  };

  const scheduleSuggestions = (value) => {
    if (suggestTimerRef.current) clearTimeout(suggestTimerRef.current);
    const localMatches = getMemniLocalSuggestions(value);
    if (!value || value.length < CONFIG.SUGGESTION_MIN_CHARS) {
      suggestReqRef.current += 1;
      setSuggestions(localMatches);
      return;
    }
    if (localMatches.length > 0) {
      setSuggestions(localMatches);
    }
    suggestTimerRef.current = setTimeout(() => fetchSuggestions(value), CONFIG.DEBOUNCE_DELAY);
  };

  useEffect(
    () => () => {
      if (suggestTimerRef.current) clearTimeout(suggestTimerRef.current);
    },
    []
  );

  const handleOpenSearchUI = (target = "dest") => {
    setSearchTargetField(target);
    setShowSearchUI(true);
    const currentText = target === "pickup" ? thirdPartyPickup : dest;
    const initialLocal = getMemniLocalSuggestions(currentText);
    setSuggestions(initialLocal);
  };

  const handleSelectSuggestion = (item) => {
    const label = item._label || formatSuggestionLabel(item);
    const coords = [parseFloat(item.lat), parseFloat(item.lon)];
    if (suggestTimerRef.current) clearTimeout(suggestTimerRef.current);
    suggestReqRef.current += 1;

    if (item.id && isRuralMode) setFeaturedLandmarkId(item.id);
    else setFeaturedLandmarkId(null);

    const detectedSector = detectSectorFromText(`${label.main} ${label.secondary} ${item.display_name || ""}`);
    if (detectedSector && detectedSector !== currentSectorKey) {
      applySectorAutomatically(detectedSector);
    }

    if (searchTargetField === "pickup") {
      setThirdPartyPickup(label.main);
      setThirdPartyPickupPos(coords);
      setRecenterRequest([...coords]);
      setTimeout(() => setRecenterRequest(null), 1000);
    } else {
      setDest(label.main);
      setDestPos(coords);
      setRecenterRequest(null);
    }
    setSuggestions([]);
    setShowSearchUI(false);
  };

  const handleLandmarkMapClick = useCallback(
    (lm) => {
      if (!isRuralMode) return;
      const lat = Number(lm?.lat ?? lm?.latitude);
      const lng = Number(lm?.lon ?? lm?.lng ?? lm?.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      if (lm?.id) setFeaturedLandmarkId(lm.id);

      const detectedSector = detectSectorFromText(`${lm.name || ""} ${lm.secondary || ""}`);
      if (detectedSector && detectedSector !== currentSectorKey) {
        applySectorAutomatically(detectedSector);
      }

      if (isCustomThirdPartyPickup && !thirdPartyPickupPos) {
        setThirdPartyPickup(lm.name);
        setThirdPartyPickupPos([lat, lng]);
        toast.info(`Point A (récupération) : ${lm.name}`, { autoClose: 2000 });
      } else {
        setDest(lm.name);
        setDestPos([lat, lng]);
        toast.info(`Destination (Point B) : ${lm.name}`, { autoClose: 2000 });
      }
    },
    [isRuralMode, detectSectorFromText, currentSectorKey, applySectorAutomatically, isCustomThirdPartyPickup, thirdPartyPickupPos]
  );

  const selectRuralSector = (key) => {
    setCurrentSectorKey(key);
    const rural = SECTORS_CONFIG[key].isRural;
    setIsRuralMode(rural);
    setShowSectorSelector(false);
    if (rural) {
      const ruralVehicles = Object.keys(configVehicules).filter((k) => configVehicules[k].isRural);
      if (ruralVehicles.length > 0) {
        setSelectedVehicle(currentPackageWeightKg <= RURAL_LIGHT_MAX_WEIGHT_KG ? "RuralPieton" : "moto");
      }
    } else {
      setFeaturedLandmarkId(null);
      setSelectedVehicle("MotoNoStress");
      setActiveFilter("moto");
    }
  };

  const getDynamicPlaceholder = () => {
    if (searchTargetField === "pickup") {
      return "Point A : Où récupérer le colis ? (ex: Boutique / Marché...)";
    }
    return isForThirdParty ? "Point B : Où livrer le colis au tiers ?" : "Où livrer ?";
  };

  const ensureDestinationCoords = async () => {
    if (destPos) return destPos;
    if (dest && dest.trim()) {
      const resolved = await geocodeDestinationText(dest);
      if (resolved) return resolved;
    }
    return null;
  };

  const handleCommand = async () => {
    try {
      setInternalAlert(null);
      if (isCustomThirdPartyPickup && !thirdPartyPickupPos) {
        return setInternalAlert({
          type: "warning",
          message: "Sélectionnez le point de récupération (Point A) dans la liste",
        });
      }
      let resolvedDestPos = await ensureDestinationCoords();
      if (!resolvedDestPos && dest && dest.trim()) {
        resolvedDestPos = effectivePickupPos || CONFIG.DEFAULT_CENTER;
        setDestPos(resolvedDestPos);
      }
      if (!resolvedDestPos) {
        return setInternalAlert({ type: "info", message: "Indiquez une destination (Point B)" });
      }
      const v = configVehicules[selectedVehicle] || configVehicules.MotoNoStress;
      if (isForThirdParty && (!thirdPartyNameInput.trim() || !thirdPartyPhoneInput.trim())) {
        return setInternalAlert({ type: "warning", message: "Veuillez remplir les infos du tiers" });
      }
      const calculatedPrice = getPrice(selectedVehicle);
      const proposedPrice = isRuralMode
        ? ruralProposedPrices[selectedVehicle] !== undefined
          ? ruralProposedPrices[selectedVehicle]
          : calculatedPrice
        : v.isArrangement && urbanNegoPrice
        ? parseInt(urbanNegoPrice, 10)
        : calculatedPrice;
      const pickupAddress = effectivePickupLabel;
      const pickupLocation = effectivePickupPos ? { lat: effectivePickupPos[0], lng: effectivePickupPos[1] } : null;
      const resolvedRural = isRuralMode || isRuralDeliveryFlow;
      const resolvedSector = isRuralPlaceText(`${dest} ${thirdPartyPickup}`) ? "alepe" : currentSectorKey;

      navigate("/confirmation", {
        state: {
          orderId: state.orderId || null,
          vendeurId: state.vendeurId || null,
          coursierId: state.coursierId || null,
          assignedCoursierId: state.vendeurId || state.coursierId || null,
          pickupAddress,
          departAdresse: pickupAddress,
          destination: dest,
          dropoffAddress: dest,
          targetDestination: dest,
          pickupLocation,
          dropoffLocation: { lat: resolvedDestPos[0], lng: resolvedDestPos[1] },
          thirdPartyPickupAddress: isCustomThirdPartyPickup ? thirdPartyPickup : null,
          thirdPartyPickupLocation:
            isCustomThirdPartyPickup && thirdPartyPickupPos
              ? { lat: thirdPartyPickupPos[0], lng: thirdPartyPickupPos[1] }
              : null,
          distanceKm,
          vehicle: selectedVehicle,
          mode: v.mode,
          price: calculatedPrice,
          proposedPrice,
          estimatedPrice: calculatedPrice,
          deliveryParams,
          isCompteur: false,
          baseFare: null,
          isForThirdParty,
          thirdPartyLocation: isForThirdParty ? (dest || thirdPartyPickup || "") : "",
          clientName: thirdPartyNameInput,
          clientPhone: thirdPartyPhoneInput,
          thirdPartyName: thirdPartyNameInput,
          thirdPartyPhone: thirdPartyPhoneInput,
          prefillName: thirdPartyNameInput,
          prefillPhone: thirdPartyPhoneInput,
          isNegoActive: isRuralMode
            ? ruralProposedPrices[selectedVehicle] !== undefined &&
              ruralProposedPrices[selectedVehicle] !== calculatedPrice
            : !!v.isArrangement,
          wantArret: false,
          isTiersOrder: isForThirdParty,
          fromVendeur: isTiersFromVendeur,
          isTiersFromVendeur,
          isTiersFromCoursier,
          isRuralMode: resolvedRural,
          isRuralCourse: resolvedRural,
          isAbidjanToRural: false,
          ruralSector: resolvedSector,
          currentSectorKey: resolvedSector,
        },
      });
    } catch (err) {
      console.error("Erreur handleCommand:", err);
      toast.error("Erreur lors de l'ouverture de la confirmation.");
    }
  };

  const maskData = (value, type = "text") => {
    if (!value) return "";
    if (type === "phone") {
      const cleaned = value.toString().trim();
      if (cleaned.length <= 4) return "****";
      return `${cleaned.slice(0, 2)}****${cleaned.slice(-2)}`;
    }
    return value
      .toString()
      .trim()
      .split(" ")
      .map((part) => (part.length > 1 ? `${part[0]}***` : part))
      .join(" ");
  };

  const dynamicUI = useMemo(() => {
    const list = Object.keys(configVehicules)
      .filter((k) => (isRuralMode ? configVehicules[k].isRural : !configVehicules[k].isRural && configVehicules[k].type === activeFilter))
      .map((k) => {
        const item = configVehicules[k];
        const isRuralLight = k === "RuralPieton" || k === "RuralBicyclette";
        let isDisabled = false;

        if (isRuralLight) {
          if (exceedsRuralLightWeightLimit) {
            isDisabled = true;
          } else if (!isVendorRuralToRuralThirdParty) {
            if (k === "RuralPieton" && distanceKm > 2) isDisabled = true;
            if (k === "RuralBicyclette" && distanceKm > 5) isDisabled = true;
          }
        } else {
          if (k === "TaxiEco" && distanceKm > 2) isDisabled = true;
          if (k === "TaxiConfort" && distanceKm > 5) isDisabled = true;
        }

        return { key: k, ...item, isDisabled, isRuralLight };
      });

    if (isRuralMode && isVendorRuralToRuralThirdParty && !exceedsRuralLightWeightLimit) {
      return [...list].sort((a, b) => {
        if (a.isRuralLight && !b.isRuralLight) return -1;
        if (!a.isRuralLight && b.isRuralLight) return 1;
        return 0;
      });
    }

    return list;
  }, [configVehicules, isRuralMode, activeFilter, distanceKm, exceedsRuralLightWeightLimit, isVendorRuralToRuralThirdParty]);

  const estimatedTimeMin = getEstimatedTimeMinutes();
  // PC : le panneau est une colonne latérale, il ne recouvre plus le bas de la carte
  const floatingBottom = (isDesktop ? 0 : panelHeight) + 24 + (activeCourse ? 96 : 0);
  const activeOrderPrice = getPrice(selectedVehicle);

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
            <p className="ch-modal-text">
              Pour valider votre compte et confirmer vos paiements Wave, veuillez enregistrer le contact assistance.
            </p>
            <button type="button" onClick={handleRegisterAssistance} className="ch-modal-btn">
              <CheckCircle2 size={16} /> ENREGISTRER LE CONTACT ASSISTANCE
            </button>
          </div>
        </div>
      )}

      {internalAlert && (
        <div className={`ch-alert ch-alert--${["error", "warning"].includes(internalAlert.type) ? internalAlert.type : "info"}`}>
          <span>{internalAlert.message}</span>
          <button type="button" onClick={() => setInternalAlert(null)} className="ch-alert-close" aria-label="Fermer">
            <X size={14} />
          </button>
        </div>
      )}

      <div className="home-header" ref={headerRef}>
        <div className="sector-pill-container">
          <button className="sector-pill-btn" onClick={() => setShowSectorSelector(!showSectorSelector)}>
            <MapPin size={12} className="ch-icon-orange" />
            <span>
              Secteur: <strong>{currentSectorData.name}</strong>
            </span>
          </button>
        </div>
        <div className="current-location-badge">
          <div className="client-dot-small"></div>
          <span>{effectivePickupLabel}</span>
        </div>

        {distanceKm > 0 && (
          <div className="distance-badges-container">
            <div className="distance-badge-top">
              <Route size={14} />
              <span>{distanceKm.toFixed(1)} km</span>
            </div>
            {estimatedTimeMin !== null && (
              <div className="distance-badge-top time-badge">
                <Clock size={14} />
                <span>~{estimatedTimeMin} min</span>
              </div>
            )}
          </div>
        )}
      </div>

      <SideNav
        isOpen={isSideNavOpen}
        onOpen={() => setIsSideNavOpen(true)}
        onClose={() => setIsSideNavOpen(false)}
        currentUser={currentUser}
        userData={userData}
        unreadCount={unreadCount}
      />

      <PhoneVerifyGate userData={userData} />
      <TermsGate userData={userData} />

      <ParametresLivraisonModal
        isOpen={isDeliveryParamsOpen}
        onClose={() => setIsDeliveryParamsOpen(false)}
        vehicleKey={selectedVehicle}
        vehicleConfig={configVehicules[selectedVehicle]}
        deliveryParams={deliveryParams}
        onSaveParams={(updated) => {
          const nextWeight = Number(updated?.weightKg) || 0;
          const normalized = {
            ...updated,
            weightKg: nextWeight,
            isWithinLimits: nextWeight <= RURAL_LIGHT_MAX_WEIGHT_KG,
          };
          setDeliveryParams(normalized);
          if (isRuralMode && nextWeight > RURAL_LIGHT_MAX_WEIGHT_KG) {
            if (selectedVehicle === "RuralPieton" || selectedVehicle === "RuralBicyclette") {
              setSelectedVehicle("moto");
              toast.info(`Poids > ${RURAL_LIGHT_MAX_WEIGHT_KG} kg : bascule automatique sur Moto.`, { autoClose: 3000 });
            }
          } else if (isRuralMode && isVendorRuralToRuralThirdParty && nextWeight <= RURAL_LIGHT_MAX_WEIGHT_KG) {
            toast.success(`Poids ≤ ${RURAL_LIGHT_MAX_WEIGHT_KG} kg : Piéton / Bicyclette rural prioritaire.`);
          } else {
            toast.success("Paramètres de livraison enregistrés");
          }
        }}
        onSelectVehicle={(nextVehicleKey) => {
          const targetSpec = configVehicules[nextVehicleKey];
          if (targetSpec) {
            if (!targetSpec.isRural && targetSpec.type) {
              setActiveFilter(targetSpec.type);
            }
            setSelectedVehicle(nextVehicleKey);
          }
        }}
      />

      <div className="map-fullscreen">
        {webglOk ? (
          <Map3D
            userPos={userPos}
            pickupPos={effectivePickupPos}
            destPos={destPos}
            route={route}
            drivers={onlineDrivers}
            landmarks={isRuralMode ? enrichedLandmarks : []}
            showLandmarks={isRuralMode}
            featuredLandmarkId={isRuralMode ? featuredLandmarkId : null}
            onLandmarkClick={handleLandmarkMapClick}
            pickupLabel={effectivePickupLabel}
            destLabel={dest}
            recenterRequest={recenterRequest}
            pitch={65}
            controlsTopOffset={headerHeight + MAP_BTN_GAP}
            topInset={headerHeight + 70}
            bottomInset={(isDesktop ? 0 : panelHeight) + 30 + (activeCourse ? 96 : 0)}
          />
        ) : (
          <div className="ch-map-fallback">
            La carte nécessite WebGL. Activez l&apos;accélération matérielle ou utilisez un autre navigateur.
          </div>
        )}
      </div>

      {!isMarketOpen && !showSearchUI && (
        <>
          <button
            type="button"
            onClick={() => {
              if (effectivePickupPos) {
                setRecenterRequest([...effectivePickupPos]);
                setTimeout(() => setRecenterRequest(null), 1000);
              }
            }}
            className="recenter-map-btn"
            title="Recentrer sur le point de départ"
          >
            <Target size={24} className="ch-icon-orange" />
          </button>

          <button
            type="button"
            onClick={() => {
              navigate("/marketplace-full", {
                state: {
                  sector: currentSectorKey,
                  sectorName: currentSectorData.name,
                  isRuralMode,
                  pickupAddress: effectivePickupLabel,
                  pickupLocation: effectivePickupPos
                    ? { lat: effectivePickupPos[0], lng: effectivePickupPos[1] }
                    : null,
                },
              });
            }}
            className="market-image-btn"
            title="Ouvrir le marché officiel"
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
              onTouchStart={(e) => {
                touchStartYRef.current = e.touches[0].clientY;
              }}
              onTouchEnd={handleMarketHandleTouchEnd}
            >
              <div className="market-drag-handle" />
            </div>

            <div className="market-header">
              <div className="market-tabs">
                <button
                  type="button"
                  className={`market-tab ${marketTab === "marche" ? "active" : ""}`}
                  onClick={() => setMarketTab("marche")}
                >
                  Marché
                </button>
                <button
                  type="button"
                  className={`market-tab ${marketTab === "livraison" ? "active" : ""}`}
                  onClick={() => {
                    setMarketTab("livraison");
                    closeMarket();
                  }}
                >
                  Livraison
                </button>
              </div>
              <div className="market-header-actions">
                <button
                  type="button"
                  className="market-icon-btn"
                  onClick={() => setIsMarketFullScreen((v) => !v)}
                  aria-label={isMarketFullScreen ? "Réduire" : "Plein écran"}
                >
                  {isMarketFullScreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                </button>
                <button type="button" className="market-icon-btn close" onClick={closeMarket} aria-label="Fermer">
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="market-search">
              <Search size={16} className="ch-icon-muted" />
              <input
                type="text"
                placeholder="Rechercher un produit ou une boutique"
                value={marketQuery}
                onChange={(e) => setMarketQuery(e.target.value)}
              />
            </div>

            <div className="market-content-scroll">
              {loadingProducts ? (
                <div className="market-state">
                  <Loader2 className="ch-spin" size={22} /> Chargement des produits…
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="market-state">
                  {marketQuery
                    ? "Aucun produit ne correspond à votre recherche."
                    : "Aucun produit disponible pour le moment."}
                </div>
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
                          <button
                            type="button"
                            className="market-add-btn"
                            onClick={() => handleAddToCart(p)}
                            aria-label={`Ajouter ${p.name} au panier`}
                          >
                            <Plus size={16} />
                          </button>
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
            <input
              type="text"
              placeholder={getDynamicPlaceholder()}
              value={searchTargetField === "pickup" ? thirdPartyPickup : dest}
              onChange={(e) => {
                const val = e.target.value;
                if (searchTargetField === "pickup") {
                  setThirdPartyPickup(val);
                  if (!val) setThirdPartyPickupPos(null);
                } else {
                  setDest(val);
                  if (!val) {
                    setDestPos(null);
                    setFeaturedLandmarkId(null);
                  }
                }
                scheduleSuggestions(val);
              }}
              autoFocus
            />
            <button onClick={() => setShowSearchUI(false)}>
              <X size={20} />
            </button>
          </div>
          <div className="suggestions-list">
            {searchTargetField === "pickup" && userPos && (
              <div
                className="suggestion-item"
                onClick={() => {
                  setThirdPartyPickup(pickup);
                  setThirdPartyPickupPos([...userPos]);
                  setShowSearchUI(false);
                }}
              >
                <div className="suggestion-pin" style={{ border: "1.5px solid #10b981", background: "#ecfdf5" }}>
                  <Target size={15} color="#059669" />
                </div>
                <div className="suggestion-text">
                  <span className="suggestion-main">Utiliser ma position actuelle</span>
                  <span className="suggestion-sub">{pickup}</span>
                </div>
              </div>
            )}
            {suggestions.length === 0 ? (
              <p className="suggestions-empty">
                {(searchTargetField === "pickup" ? thirdPartyPickup : dest)?.length >= CONFIG.SUGGESTION_MIN_CHARS
                  ? `Aucun résultat pour « ${searchTargetField === "pickup" ? thirdPartyPickup : dest} »...`
                  : "Tapez un lieu ou un repère..."}
              </p>
            ) : (
              suggestions.map((item, index) => {
                const label = item._label || { main: item.display_name?.split(",")[0], secondary: "" };
                return (
                  <div key={index} className="suggestion-item" onClick={() => handleSelectSuggestion(item)}>
                    <div
                      className="suggestion-pin"
                      style={item.color ? { border: `1.5px solid ${item.color}`, background: "#fff" } : undefined}
                    >
                      {item.icon ? (
                        <span style={{ fontSize: "15px", lineHeight: 1 }}>{item.icon}</span>
                      ) : (
                        <MapPin size={16} className="ch-icon-violet" />
                      )}
                    </div>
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
                {Object.keys(SECTORS_CONFIG).map((secKey) => (
                  <div
                    key={secKey}
                    className={`sector-item ${currentSectorKey === secKey ? "active" : ""}`}
                    onClick={() => selectRuralSector(secKey)}
                  >
                    <img src={SECTORS_CONFIG[secKey].img} alt={SECTORS_CONFIG[secKey].name} />
                    <span>{SECTORS_CONFIG[secKey].name}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="destination-search-box" onClick={() => handleOpenSearchUI("dest")}>
              <Search size={18} className="ch-icon-orange" />
              <span className={dest ? "dest-text-active" : "dest-placeholder"}>
                {dest || (isForThirdParty ? "Point B : Où livrer le colis ?" : getDynamicPlaceholder())}
              </span>
            </div>

            {!isRuralMode && (
              <div className="category-filter-tabs">
                <button
                  className={`tab-btn ${activeFilter === "moto" ? "active" : ""}`}
                  onClick={() => setActiveFilter("moto")}
                >
                  <img src={livraisonMotoIcon} alt="Moto" className="tab-icon" /> Moto
                </button>
                <button
                  className={`tab-btn ${activeFilter === "vtc" ? "active" : ""}`}
                  onClick={() => setActiveFilter("vtc")}
                >
                  <img src={courseVtcIcon} alt="Cargo" className="tab-icon" /> Cargo
                </button>
                <button
                  className={`tab-btn ${activeFilter === "taxi" ? "active" : ""}`}
                  onClick={() => setActiveFilter("taxi")}
                >
                  <img src={taxiEcoImg} alt="Hustler" className="tab-icon" /> Hustling
                </button>
              </div>
            )}

            <div className="vehicles-horizontal-scroll">
              {dynamicUI.map((item) => {
                const isSelected = selectedVehicle === item.key;
                const calculatedPrice = getPrice(item.key);
                return (
                  <div
                    key={item.key}
                    className={`vehicle-card ${isSelected ? "selected" : ""} ${item.isDisabled ? "is-disabled" : ""}`}
                    onClick={() => {
                      if (!item.isDisabled) {
                        if (selectedVehicle === item.key) {
                          setIsDeliveryParamsOpen(true);
                        } else {
                          setSelectedVehicle(item.key);
                        }
                      }
                    }}
                  >
                    <img src={item.img} alt={item.mode} className="vehicle-img" />
                    <div className="vehicle-info">
                      <span className="vehicle-title">{item.mode}</span>
                      <span className="vehicle-price">
                        {item.fixedRule ? (
                          <span className="animated-price ch-price-stack">
                            <span>{calculatedPrice.toLocaleString()} F</span>
                            <span className="ch-price-note">
                              {item.key === "MotoNoStress"
                                ? "Prix Fixe"
                                : item.key === "RuralPieton" || item.key === "RuralBicyclette"
                                ? `≤ ${RURAL_LIGHT_MAX_WEIGHT_KG}kg`
                                : item.key === "TaxiEco"
                                ? "Max 2km"
                                : "Max 5km"}
                            </span>
                          </span>
                        ) : (
                          <span className="animated-price">{calculatedPrice.toLocaleString()} FCFA</span>
                        )}
                      </span>
                      {isSelected && !item.isDisabled && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setIsDeliveryParamsOpen(true);
                          }}
                          style={{
                            marginTop: "10px",
                            marginBottom: "-15px",
                            background: "#f3e8ff",
                            color: "#6d28d9",
                            border: "1px solid #ddd6fe",
                            borderRadius: "8px",
                            padding: "2px 6px",
                            fontSize: "10px",
                            fontWeight: 700,
                            cursor: "pointer",
                          }}
                        >
                          Paramètres colis ({deliveryParams.weightKg}kg)
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="third-party-toggle">
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={isForThirdParty}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIsForThirdParty(checked);
                    if (!checked) {
                      setThirdPartyPickup("");
                      setThirdPartyPickupPos(null);
                    }
                  }}
                />
                <span>Commander pour quelqu&apos;un d&apos;autre ?</span>
              </label>
            </div>

            {isForThirdParty && (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px", width: "100%", marginBottom: "10px" }}>
                {isRuralDeliveryFlow && (
                  <div
                    style={{
                      fontSize: "11px",
                      fontWeight: 700,
                      color: "#9a3412",
                      background: "#ffedd5",
                      border: "1px solid #fdba74",
                      borderRadius: "8px",
                      padding: "6px 10px",
                    }}
                  >
                    Livraison rurale ({currentSectorData.name}) pour un tiers — Piéton / Bicyclette prioritaire jusqu&apos;à {RURAL_LIGHT_MAX_WEIGHT_KG} kg ({currentPackageWeightKg} kg actuellement)
                  </div>
                )}

                <div
                  onClick={() => handleOpenSearchUI("dest")}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    padding: "9px 12px",
                    borderRadius: "12px",
                    cursor: "pointer",
                    border: destPos ? "1.5px solid #10b981" : "1.5px dashed #2563eb",
                    background: destPos ? "#f0fdf4" : "#eff6ff",
                  }}
                >
                  <MapPin size={15} color={destPos ? "#059669" : "#2563eb"} style={{ flexShrink: 0 }} />
                  <span
                    style={{
                      fontSize: "12.5px",
                      fontWeight: dest ? 600 : 500,
                      color: dest ? "#0f172a" : "#1e40af",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {dest || "Point B : Choisir la destination de livraison du tiers"}
                  </span>
                </div>

                {!isTiersActive && (
                  <div
                    onClick={() => handleOpenSearchUI("pickup")}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      padding: "9px 12px",
                      borderRadius: "12px",
                      cursor: "pointer",
                      border: thirdPartyPickupPos ? "1.5px solid #10b981" : "1.5px dashed #f97316",
                      background: thirdPartyPickupPos ? "#f0fdf4" : "#fff7ed",
                    }}
                  >
                    <MapPin size={15} color={thirdPartyPickupPos ? "#059669" : "#ea580c"} style={{ flexShrink: 0 }} />
                    <span
                      style={{
                        fontSize: "12.5px",
                        fontWeight: thirdPartyPickup ? 600 : 500,
                        color: thirdPartyPickup ? "#0f172a" : "#9a3412",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {thirdPartyPickup || "Point A : Choisir le point de récupération"}
                    </span>
                  </div>
                )}

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", width: "100%" }}>
                  <div className="input-with-icon" style={{ minWidth: 0 }}>
                    <User size={14} style={{ flexShrink: 0 }} />
                    <input
                      type="text"
                      placeholder="Nom bénéficiaire"
                      value={isTiersActive ? maskData(thirdPartyNameInput, "text") : thirdPartyNameInput}
                      onChange={(e) => {
                        if (!isTiersActive) setThirdPartyNameInput(e.target.value);
                      }}
                      readOnly={isTiersActive}
                      style={{ width: "100%", minWidth: 0 }}
                    />
                  </div>
                  <div className="input-with-icon" style={{ minWidth: 0 }}>
                    <Phone size={14} style={{ flexShrink: 0 }} />
                    <input
                      type="tel"
                      placeholder="Téléphone"
                      value={isTiersActive ? maskData(thirdPartyPhoneInput, "phone") : thirdPartyPhoneInput}
                      onChange={(e) => {
                        if (!isTiersActive) setThirdPartyPhoneInput(e.target.value);
                      }}
                      readOnly={isTiersActive}
                      style={{ width: "100%", minWidth: 0 }}
                    />
                  </div>
                </div>
              </div>
            )}

            {isOutOfRangeForRural && (
              <div
                className="ch-out-of-range-banner"
                style={{
                  background: "#fff3cd",
                  border: "1px solid #ffeeba",
                  padding: "12px",
                  borderRadius: "12px",
                  marginBottom: "12px",
                  fontSize: "13px",
                  color: "#856404",
                }}
              >
                <p style={{ fontWeight: "bold", margin: "0 0 4px 0" }}>
                  ⚠️ {exceedsRuralLightWeightLimit
                    ? `Poids supérieur à ${RURAL_LIGHT_MAX_WEIGHT_KG} kg (${currentPackageWeightKg} kg)`
                    : "Distance supérieure à 5 km en zone rurale"}
                </p>
                <p style={{ margin: 0 }}>
                  {exceedsRuralLightWeightLimit
                    ? `Au-delà de ${RURAL_LIGHT_MAX_WEIGHT_KG} kg, les modes Piéton et Bicyclette sont indisponibles. Utilisez Moto, Saloni, VTC Rural ou Antara.`
                    : "Pour cette distance, le mode léger n'est plus disponible. Veuillez opter pour une moto."}
                </p>

                {similarLocalProducts.length > 0 && (
                  <div style={{ marginTop: "10px" }}>
                    <span style={{ fontWeight: "650", display: "block", marginBottom: "6px" }}>
                      Produits similaires disponibles localement :
                    </span>
                    <div style={{ display: "flex", gap: "8px", overflowX: "auto", paddingBottom: "4px" }}>
                      {similarLocalProducts.map((prod) => (
                        <div
                          key={prod.id}
                          style={{
                            background: "#fff",
                            padding: "8px",
                            borderRadius: "8px",
                            border: "1px solid #ddd",
                            minWidth: "130px",
                            textAlign: "center",
                            flexShrink: 0,
                          }}
                        >
                          <span
                            style={{
                              display: "block",
                              fontSize: "11px",
                              fontWeight: "bold",
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {prod.nom || prod.name}
                          </span>
                          <span style={{ display: "block", fontSize: "10px", color: "#e67e22", marginTop: "2px" }}>
                            {(prod.prix || prod.price).toLocaleString()} FCFA
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="action-button-container">
              {(isRuralMode || configVehicules[selectedVehicle]?.isArrangement) && !isOutOfRangeForRural && (
                <button
                  className="nego-trigger-btn"
                  onClick={async () => {
                    if (isCustomThirdPartyPickup && !thirdPartyPickupPos) {
                      setInternalAlert({
                        type: "warning",
                        message: "Sélectionnez d'abord le point de récupération (Point A)",
                      });
                      return;
                    }
                    const resolvedDestPos = await ensureDestinationCoords();
                    if (!resolvedDestPos) {
                      setInternalAlert({ type: "info", message: "Indiquez d'abord une destination (Point B)" });
                      return;
                    }
                    const v = configVehicules[selectedVehicle];
                    const calculatedPrice = getPrice(selectedVehicle);
                    const resolvedRural = isRuralMode || isRuralDeliveryFlow;
                    const resolvedSector = isRuralPlaceText(`${dest} ${thirdPartyPickup}`) ? "alepe" : currentSectorKey;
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
                        pickupAddress: effectivePickupLabel,
                        pickupLocation: effectivePickupPos
                          ? { lat: effectivePickupPos[0], lng: effectivePickupPos[1] }
                          : null,
                        dropoffLocation: { lat: resolvedDestPos[0], lng: resolvedDestPos[1] },
                        thirdPartyPickupAddress: isCustomThirdPartyPickup ? thirdPartyPickup : null,
                        thirdPartyPickupLocation:
                          isCustomThirdPartyPickup && thirdPartyPickupPos
                            ? { lat: thirdPartyPickupPos[0], lng: thirdPartyPickupPos[1] }
                            : null,
                        distanceKm,
                        deliveryParams,
                        isForThirdParty,
                        thirdPartyLocation: isForThirdParty ? (dest || thirdPartyPickup || "") : "",
                        clientName: thirdPartyNameInput,
                        clientPhone: thirdPartyPhoneInput,
                        isRuralMode: resolvedRural,
                        isRuralCourse: resolvedRural,
                        isAbidjanToRural: false,
                        ruralSector: resolvedSector,
                        currentSectorKey: resolvedSector,
                      },
                    });
                  }}
                >
                  <Banknote size={18} /> Proposer un tarif
                </button>
              )}

              <button
                className={`submit-order-btn ${isOutOfRangeForRural ? "btn-disabled-range" : ""}`}
                onClick={handleCommand}
                disabled={isOutOfRangeForRural}
                style={isOutOfRangeForRural ? { background: "#94a3b8", cursor: "not-allowed", opacity: 0.8 } : {}}
              >
                {isOutOfRangeForRural
                  ? exceedsRuralLightWeightLimit
                    ? `Poids > ${RURAL_LIGHT_MAX_WEIGHT_KG}kg : Choisissez Moto / Cargo rural`
                    : "Distance > 5km : Optez pour une moto"
                  : configVehicules[selectedVehicle]?.isArrangement
                  ? `Commander (${activeOrderPrice.toLocaleString()} FCFA) · Négociable`
                  : `Commander (${activeOrderPrice.toLocaleString()} FCFA)`}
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
            <button
              type="button"
              onClick={() => navigate(`/tracking/${activeCourse.id}`)}
              className="ch-course-track-btn"
            >
              Suivre le tracking →
            </button>
          </div>
          <div className="ch-course-progress">
            <div
              className="ch-course-progress-bar"
              style={{ "--ch-progress": `${getProgressPercentage(activeCourse.status)}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
