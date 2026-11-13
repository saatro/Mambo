// src/pages/Tracking.js
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { doc, onSnapshot, serverTimestamp, updateDoc, collection, query, where, limit } from "firebase/firestore";
import { Phone, Car, ShieldCheck, BadgeCheck, Star, Menu, Crosshair } from "lucide-react";
import { ToastContainer, toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import { db, auth } from "../firebase";

import "./Tracking.css";
import SideNav from "../components/SideNav";
import Map3D from "../components/Map3D/Map3D";
import "../components/SideMenu.css";

import { getDriverMarkerIcon } from "../utils/driverIcons";

let assignSound = "";
let arrivalSound = "";

try {
  assignSound = require("../assets/sounds/assign.mp3");
} catch (e) {
  assignSound = "https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3";
}

try {
  arrivalSound = require("../assets/sounds/arrival.mp3");
} catch (e) {
  arrivalSound = "https://assets.mixkit.co/active_storage/sfx/1435/1435-preview.mp3";
}

function getVehicleIconImage(livreur, mission) {
  const raw = (livreur?.typeVehicule || livreur?.vehicleType || mission?.vehicleType || mission?.vehicleId || "moto").toString().toLowerCase();
  const type = ["suv", "camion", "cargo", "confort", "eco", "taxi", "moto", "vtc", "antara", "saloni"].find((t) => raw.includes(t)) || raw;
  const mode = (livreur?.modeVtc || mission?.courseMode || mission?.mode || "").toString();
  return getDriverMarkerIcon(type, mode);
}

function extractCoords(userData) {
  if (!userData) return null;
  if (userData.location?.lat != null && userData.location?.lng != null) return [Number(userData.location.lat), Number(userData.location.lng)];
  if (userData.lat != null && userData.lng != null) return [Number(userData.lat), Number(userData.lng)];
  if (userData.latitude != null && userData.longitude != null) return [Number(userData.latitude), Number(userData.longitude)];
  return null;
}

function resolveLivreurId(mission) {
  if (!mission) return null;
  return mission.assignedLivreurId || mission.driverId || mission.livreurId || null;
}

function toLatLng(loc) {
  if (!loc || loc.lat == null || loc.lng == null) return null;
  const lat = Number(loc.lat);
  const lng = Number(loc.lng);
  return Number.isFinite(lat) && Number.isFinite(lng) ? [lat, lng] : null;
}

function hasWebGL() {
  try {
    const canvas = document.createElement("canvas");
    return !!(window.WebGLRenderingContext && (canvas.getContext("webgl") || canvas.getContext("experimental-webgl")));
  } catch (e) {
    return false;
  }
}

export default function Tracking() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [mission, setMission] = useState(null);
  const [driverData, setDriverData] = useState(null);
  const [webglOk] = useState(() => hasWebGL());
  const [driverPos, setDriverPos] = useState(null);
  const [followEnabled, setFollowEnabled] = useState(true);
  const [recenterTick, setRecenterTick] = useState(0);
  const [animatedRoute, setAnimatedRoute] = useState([]);
  const [distanceKm, setDistanceKm] = useState("0");
  const [durationMin, setDurationMin] = useState(0);
  const [panelHeight, setPanelHeight] = useState(42);
  const [isDragging, setIsDragging] = useState(false);
  const [cancelHelpOpen, setCancelHelpOpen] = useState(false);
  const [isSideNavOpen, setIsSideNavOpen] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [userData, setUserData] = useState(null);
  const [unreadCount, setUnreadCount] = useState(0);

  const dragStartY = useRef(0);
  const dragStartHeight = useRef(42);
  const hasPlayedAssignSound = useRef(false);
  const hasPlayedArrivalSound = useRef(false);
  const assignSoundRef = useRef(null);
  const arrivalSoundRef = useRef(null);
  const lastRouteKeyRef = useRef("");

  useEffect(() => {
    let unsubProfile = null;
    const unsubAuth = auth.onAuthStateChanged((u) => {
      setCurrentUser(u);
      if (unsubProfile) { unsubProfile(); unsubProfile = null; }
      if (u) {
        unsubProfile = onSnapshot(doc(db, "users", u.uid), (s) => {
          if (s.exists()) setUserData(s.data());
        });
      }
    });
    return () => { unsubAuth(); if (unsubProfile) unsubProfile(); };
  }, []);

  useEffect(() => {
    if (!currentUser?.uid) return;
    const unreadQuery = query(collection(db, "inAppMessages"), where("receiverId", "==", currentUser.uid), where("read", "==", false));
    const unsubscribeInApp = onSnapshot(unreadQuery, (snapshot) => {
      setUnreadCount(snapshot.size);
    }, (err) => console.warn("Erreur messages non lus:", err.message));
    return () => unsubscribeInApp();
  }, [currentUser?.uid]);

  useEffect(() => {
    if (assignSound) assignSoundRef.current = new Audio(assignSound);
    if (arrivalSound) arrivalSoundRef.current = new Audio(arrivalSound);
  }, []);

  const isLivreurRole = !!auth.currentUser?.uid && (
    auth.currentUser.uid === mission?.assignedLivreurId ||
    auth.currentUser.uid === mission?.driverId ||
    auth.currentUser.uid === mission?.livreurId
  );

  useEffect(() => {
    let unsub = () => {};

    function processMissionData(data) {
      if (data.status === "accepted" && !hasPlayedAssignSound.current) {
        if (assignSoundRef.current) assignSoundRef.current.play().catch(() => {});
        toast.success("Chauffeur en route !");
        hasPlayedAssignSound.current = true;
      }
      if (data.status === "arrived_at_pickup" && !hasPlayedArrivalSound.current) {
        if (arrivalSoundRef.current) arrivalSoundRef.current.play().catch(() => {});
        toast.info("Votre chauffeur est arrivé !");
        hasPlayedArrivalSound.current = true;
      }
      setMission(data);
      if (data.status === "completed" || data.status === "cancelled") {
        setTimeout(() => navigate("/"), 2500);
      }
    }

    if (id) {
      unsub = onSnapshot(doc(db, "courses", id), (snap) => {
        if (snap.exists()) processMissionData({ id: snap.id, ...snap.data() });
      });
    } else if (auth.currentUser) {
      const currentUserId = auth.currentUser.uid;
      const q = query(
        collection(db, "courses"),
        where("status", "in", ["pending", "offering", "accepted", "arrived_at_pickup", "ready_for_pickup", "in_transit"]),
        limit(15)
      );
      unsub = onSnapshot(q, (snap) => {
        if (snap.empty) return;
        const courses = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        let missionData = courses.find(
          (c) => c.assignedLivreurId === currentUserId || c.driverId === currentUserId || c.livreurId === currentUserId || c.clientId === currentUserId
        );
        if (!missionData) {
          missionData = courses.filter((c) => c.status === "pending" || c.status === "offering").sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))[0];
        }
        if (missionData) processMissionData(missionData);
      });
    }
    return () => unsub();
  }, [id, navigate]);

  const driverUid = resolveLivreurId(mission);

  useEffect(() => {
    if (!driverUid) {
      setDriverData(null);
      setDriverPos(null);
      return undefined;
    }
    const unsubDriver = onSnapshot(doc(db, "users", driverUid), (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      setDriverData(d);
      const coords = extractCoords(d);
      if (coords && Number.isFinite(coords[0]) && Number.isFinite(coords[1])) {
        setDriverPos((prev) => (prev && prev[0] === coords[0] && prev[1] === coords[1] ? prev : coords));
      }
    });
    return () => unsubDriver();
  }, [driverUid]);

  const targetLat = mission?.status === "in_transit" ? mission?.dropoffLocation?.lat : mission?.pickupLocation?.lat;
  const targetLng = mission?.status === "in_transit" ? mission?.dropoffLocation?.lng : mission?.pickupLocation?.lng;
  const targetPos = useMemo(() => toLatLng({ lat: targetLat, lng: targetLng }), [targetLat, targetLng]);
  const targetLabel = mission?.status === "in_transit" ? "Livraison" : "Ramassage";

  const clientLat = mission?.clientLocation?.lat || mission?.pickupLocation?.lat || userData?.location?.lat;
  const clientLng = mission?.clientLocation?.lng || mission?.pickupLocation?.lng || userData?.location?.lng;
  const clientPos = useMemo(() => toLatLng({ lat: clientLat, lng: clientLng }), [clientLat, clientLng]);

  const updateRoute = useCallback(async (start, end) => {
    try {
      if (!start || !end || end.lat == null || end.lng == null) return;
      const key = `${start[0].toFixed(5)},${start[1].toFixed(5)}>${Number(end.lat).toFixed(5)},${Number(end.lng).toFixed(5)}`;
      if (key === lastRouteKeyRef.current) return;
      lastRouteKeyRef.current = key;

      const url = `https://router.project-osrm.org/route/v1/driving/${start[1]},${start[0]};${end.lng},${end.lat}?overview=full&geometries=geojson`;
      const res = await fetch(url);
      const data = await res.json();

      if (data.routes?.[0]) {
        const coords = data.routes[0].geometry.coordinates.map((c) => [c[1], c[0]]);
        setAnimatedRoute(coords);
        setDistanceKm((data.routes[0].distance / 1000).toFixed(1));
        setDurationMin(Math.ceil(data.routes[0].duration / 60));
      }
    } catch (e) {
      console.error("Erreur OSRM:", e);
    }
  }, []);

  useEffect(() => {
    if (driverPos && targetPos) {
      updateRoute(driverPos, { lat: targetPos[0], lng: targetPos[1] });
    } else {
      lastRouteKeyRef.current = "";
      setAnimatedRoute([]);
    }
  }, [driverPos, targetPos, updateRoute]);

  const handleUserMapMove = useCallback(() => setFollowEnabled(false), []);

  const handlePanelDragStart = useCallback((e) => {
    setIsDragging(true);
    const y = e.type === "touchstart" ? e.touches[0].clientY : e.clientY;
    dragStartY.current = y;
    dragStartHeight.current = panelHeight;
  }, [panelHeight]);

  const handlePanelDragMove = useCallback((e) => {
    if (!isDragging) return;
    const y = e.type === "touchmove" ? e.touches[0].clientY : e.clientY;
    const deltaPct = ((dragStartY.current - y) / window.innerHeight) * 100;
    const next = Math.max(18, Math.min(88, dragStartHeight.current + deltaPct));
    setPanelHeight(next);
  }, [isDragging]);

  const handlePanelDragEnd = useCallback(() => {
    if (!isDragging) return;
    setIsDragging(false);
    setPanelHeight((h) => {
      if (h < 29) return 25;
      if (h < 35) return 60;
      if (h < 59) return 60;
      return 60;
    });
  }, [isDragging]);

  const handleCancelCourse = async () => {
    if (!mission?.id) { navigate("/"); return; }
    const lockedStatuses = ["accepted", "arrived_at_pickup", "ready_for_pickup", "in_transit"];
    if (!isLivreurRole && lockedStatuses.includes(mission.status)) {
      setCancelHelpOpen(true);
      setPanelHeight((h) => Math.max(h, 60));
      toast.info("Annulation bloquée : dédommagement requis");
      return;
    }
    const cancelByRole = isLivreurRole ? "livreur" : "client";
    await updateDoc(doc(db, "courses", mission.id), {
      status: "cancelled",
      cancelledBy: cancelByRole,
      cancelledAt: serverTimestamp(),
    });
    navigate("/");
  };

  const handleUpdateStatus = async (newStatus) => {
    if (!mission?.id) return;
    try {
      const payload = { status: newStatus, updatedAt: serverTimestamp() };
      if (newStatus === "arrived_at_pickup") {
        payload.commissionRequested = true;
        payload.commissionRequestedAt = serverTimestamp();
      }
      await updateDoc(doc(db, "courses", mission.id), payload);

      const orderId = mission.orderId || mission.linkedOrderId;
      if (newStatus === "arrived_at_pickup" && orderId) {
        try {
          await updateDoc(doc(db, "orders", orderId), {
            status: "en_attente_commission",
            commissionNotifiedAt: serverTimestamp(),
            inAppMessage: "📦 Vos achats sont prêts ! Le livreur est arrivé. Merci de payer la commission (500 F) et d'envoyer le reçu Wave à l'assistance.",
            inAppMessageRead: false,
            inAppMessageAt: serverTimestamp(),
          });
        } catch (oe) { console.warn("Update order commission:", oe.message); }
      }
      if (newStatus === "completed" && orderId) {
        try { await updateDoc(doc(db, "orders", orderId), { status: "livre", closedAt: serverTimestamp() }); } catch (oe) { console.warn("Clôture order:", oe.message); }
      }

      if (newStatus === "in_transit") toast.success("Livraison démarrée !");
      else if (newStatus === "arrived_at_pickup") toast.info("Arrivée notifiée — en attente commission");
      else if (newStatus === "completed") { toast.success("Course terminée !"); setTimeout(() => navigate("/"), 2000); }
    } catch (error) {
      console.error(error);
      toast.error("Impossible de mettre à jour le statut.");
    }
  };

  const driverPhoto = driverData?.photoProfileURL || driverData?.vehiclePhotoURL || mission?.assignedLivreurPhoto || null;
  const vehiclePhoto = driverData?.vehiclePhotoURL || mission?.vehiclePhotoURL || null;
  const driverName = driverData?.nomComplet || `${driverData?.prenom || ""} ${driverData?.nom || ""}`.trim() || mission?.assignedLivreurName || "Chauffeur";
  const driverPhone = isLivreurRole ? mission?.thirdPartyPhone || mission?.clientPhone || mission?.telephoneClient : driverData?.telephone || mission?.assignedLivreurPhone || "";
  
  const rawVehicleType = driverData?.typeVehicule || driverData?.vehicleType || mission?.vehicleType || mission?.vehicleId || "moto";
  const vehicleType = rawVehicleType.toString().trim().toUpperCase();

  const vehicleBrand = (driverData?.marqueVehicule || mission?.vehicleBrand || "").toString().trim();
  const vehicleModel = (driverData?.modeleMoto || mission?.vehicleModel || "").toString().trim();
  const vehiclePlate = (driverData?.plaque || mission?.vehiclePlate || "").toString().trim();
  const vehicleInfo = [vehicleType, vehicleBrand || null, vehicleModel || null].filter(Boolean).join(" · ");
  
  const STATUS_FR = { 
    pending: "En attente", 
    offering: "Proposition en cours", 
    accepted: "Chauffeur en route", 
    arrived_at_pickup: "Arrivé au ramassage", 
    ready_for_pickup: "Prêt pour enlèvement", 
    in_transit: "En course", 
    arrived_at_client: "Arrivé chez le client",
    completed: "Terminée", 
    cancelled: "Annulée" 
  };
  const statusLabel = STATUS_FR[mission?.status] || (mission?.status ? String(mission.status).replace(/_/g, " ") : "Recherche...");
  
  const activeDriverIcon = getVehicleIconImage(driverData, mission);
  const driverRotation = Number(driverData?.rotation) || 0;

  const mapDrivers = useMemo(
    () => (driverPos ? [{ id: driverUid || "driver", lat: driverPos[0], lng: driverPos[1], iconUrl: activeDriverIcon, rotation: driverRotation }] : []),
    [driverPos, driverUid, activeDriverIcon, driverRotation]
  );

  const panelPx = Math.round((panelHeight / 100) * (typeof window !== "undefined" ? window.innerHeight : 700));

  return (
    <div className="tracking-container">
      <ToastContainer position="top-right" autoClose={3000} style={{ zIndex: 10000 }} />
      
      <SideNav isOpen={isSideNavOpen} onOpen={() => setIsSideNavOpen(true)} onClose={() => setIsSideNavOpen(false)} currentUser={currentUser} userData={userData} unreadCount={unreadCount} />

      <div className="absolute top-4 left-16 z-[900] flex items-center gap-2">
        <button onClick={() => setIsSideNavOpen(true)} className="relative flex items-center justify-center p-3 transition bg-white shadow-md rounded-xl text-slate-800 hover:bg-slate-100" aria-label="Menu">
          <Menu size={22} />
          {unreadCount > 0 && <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-[10px] font-bold text-white animate-pulse">{unreadCount}</span>}
        </button>
      </div>

      <div className="tracking-map-layer">
        {webglOk ? (
          <Map3D
            userPos={clientPos}
            destPos={targetPos}
            route={animatedRoute}
            drivers={mapDrivers}
            destBadge={targetLabel}
            routeColor="#6366f1"
            fitToDrivers
            followEnabled={followEnabled}
            fitPaused={isDragging}
            recenterTick={recenterTick}
            onUserMove={handleUserMapMove}
            controlsTopOffset={16}
            topInset={50}
            bottomInset={panelPx + 20}
          />
        ) : (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 24, textAlign: "center", color: "#475569", fontWeight: 700, background: "#f1f5f9", gap: "12px" }}>
            <p>La carte nécessite WebGL. Activez l'accélération matérielle ou utilisez un autre navigateur.</p>
            <div style={{ display: "flex", gap: "8px", marginTop: "8px" }}>
              <button 
                type="button" 
                onClick={() => toast.info("Zoom avant (Mode secours)")}
                style={{ padding: "8px 16px", background: "#6366f1", color: "#fff", border: "none", borderRadius: "8px", fontWeight: "bold", cursor: "pointer" }}
              >
                + Zoom
              </button>
              <button 
                type="button" 
                onClick={() => toast.info("Zoom arrière (Mode secours)")}
                style={{ padding: "8px 16px", background: "#e2e8f0", color: "#1e293b", border: "none", borderRadius: "8px", fontWeight: "bold", cursor: "pointer" }}
              >
                - Zoom
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="tracking-ui-layer" onMouseMove={handlePanelDragMove} onMouseUp={handlePanelDragEnd} onMouseLeave={handlePanelDragEnd} onTouchMove={handlePanelDragMove} onTouchEnd={handlePanelDragEnd} style={{ position: "absolute", inset: 0, zIndex: 500, pointerEvents: "none" }}>
        <button
          type="button"
          className="tracking-recenter-btn"
          onClick={() => { setFollowEnabled(true); setRecenterTick((t) => t + 1); }}
          style={{ bottom: `calc(${panelHeight}vh + 16px)`, transition: isDragging ? "none" : "bottom 0.28s cubic-bezier(0.22, 1, 0.36, 1)", opacity: followEnabled ? 0.75 : 1 }}
          aria-label="Recentrer la carte"
          title="Recentrer"
        >
          <Crosshair size={20} />
        </button>

        <div className={`tracking-panel ${isDragging ? "dragging" : ""}`} style={{ pointerEvents: "auto", height: `${panelHeight}vh`, transition: isDragging ? "none" : "height 0.28s cubic-bezier(0.22, 1, 0.36, 1)" }}>
          <div className="tracking-panel-handle" onMouseDown={handlePanelDragStart} onTouchStart={handlePanelDragStart} role="button" aria-label="Glisser le panneau">
            <div className="tracking-panel-grip" />
            <span className="tracking-panel-hint">{panelHeight < 30 ? "Glisser vers le haut" : panelHeight > 65 ? "Glisser vers le bas" : "Glisser"}</span>
          </div>

          <div className="flex items-center justify-between mb-2">
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-slate-400">Statut de la course</span>
              <h2 className="text-base font-black uppercase text-slate-800">{statusLabel}</h2>
            </div>
            {distanceKm !== "0" && (
              <div className="text-right">
                <span className="text-xs font-bold tracking-wider uppercase text-slate-400">Distance / Temps</span>
                <p className="text-sm font-black text-indigo-600">{distanceKm} km ({durationMin} min)</p>
              </div>
            )}
          </div>

          {panelHeight >= 52 ? (
            <div className="tracking-id-card">
              <div className="tracking-id-banner">
                <ShieldCheck size={14} />
                <span>Identité livreur Mambo</span>
                <BadgeCheck size={14} />
              </div>
              <div className="tracking-id-body">
                <div className="tracking-id-photo-wrap">
                  {driverPhoto ? <img src={driverPhoto} alt={driverName} className="tracking-id-photo" onError={(e) => { e.target.style.display = 'none'; }} /> : <div className="tracking-id-photo tracking-id-photo-fallback"><Car size={36} color="#94a3b8" /></div>}
                  {driverData?.isCertified && <span className="tracking-id-certified"><Star size={10} fill="#fbbf24" color="#fbbf24" /> Certifié</span>}
                </div>
                <div className="tracking-id-details">
                  <h3 className="tracking-id-name">{driverName}</h3>
                  <p className="tracking-id-role">Livreur professionnel</p>
                  <div className="tracking-id-rows">
                    {vehicleType && <div className="tracking-id-row"><span>Véhicule</span><strong>{vehicleType}</strong></div>}
                    {(vehicleBrand || vehicleModel) && <div className="tracking-id-row"><span>Modèle</span><strong>{[vehicleBrand, vehicleModel].filter(Boolean).join(" ")}</strong></div>}
                    {vehiclePlate && <div className="tracking-id-row tracking-id-plate"><span>Plaque</span><strong>{vehiclePlate}</strong></div>}
                  </div>
                  {vehiclePhoto && <div className="tracking-id-vehicle-photo"><img src={vehiclePhoto} alt="Véhicule" /></div>}
                  {driverPhone && <a href={`tel:${driverPhone}`} className="tracking-id-call"><Phone size={16} /> Appeler {driverPhone}</a>}
                </div>
              </div>
            </div>
          ) : (
            <div className="tracking-driver-card">
              <div className="tracking-driver-avatar">{driverPhoto ? <img src={driverPhoto} alt={driverName} /> : <Car size={24} className="text-slate-500" />}</div>
              <div className="tracking-driver-info">
                <h4>{driverName}</h4>
                <p className="tracking-vehicle-line">{vehicleInfo || (driverData ? vehicleType : "Chargement…")}{vehiclePlate ? ` · ${vehiclePlate}` : ""}</p>
              </div>
              {driverPhone && <a href={`tel:${driverPhone}`} className="tracking-call-btn" aria-label="Appeler"><Phone size={18} /></a>}
            </div>
          )}

          <div className="flex flex-col gap-1.5 mt-2">
            {isLivreurRole && mission?.status === "accepted" && (
              <button onClick={() => handleUpdateStatus("arrived_at_pickup")} className="w-full py-3 text-xs font-black text-white uppercase transition bg-indigo-600 shadow-md rounded-xl active:scale-95">Arrivé au point de ramassage</button>
            )}

            {isLivreurRole && (mission?.status === "arrived_at_pickup" || mission?.status === "ready_for_pickup") && (
              <button onClick={() => handleUpdateStatus("in_transit")} className="w-full py-3 text-xs font-black text-white uppercase transition bg-blue-600 shadow-md rounded-xl active:scale-95">Démarrer la course (En route)</button>
            )}

            {isLivreurRole && mission?.status === "in_transit" && (
              <button onClick={() => handleUpdateStatus("completed")} className="w-full py-3 text-xs font-black text-white uppercase transition shadow-md bg-emerald-600 rounded-xl active:scale-95">Terminer la course</button>
            )}

            {!isLivreurRole && ["pending", "offering"].includes(mission?.status) && (
              <button onClick={handleCancelCourse} className="w-full py-2.5 text-xs font-bold uppercase transition bg-rose-50 text-rose-600 rounded-xl hover:bg-rose-100">Annuler la course</button>
            )}

            {!isLivreurRole && ["accepted", "arrived_at_pickup", "ready_for_pickup", "in_transit"].includes(mission?.status) && (
              <div className="tracking-cancel-locked">
                {!cancelHelpOpen ? (
                  <button type="button" onClick={() => { setCancelHelpOpen(true); setPanelHeight((h) => Math.max(h, 62)); }} className="w-full py-2.5 text-xs font-bold uppercase transition bg-rose-50 text-rose-600 rounded-xl" style={{ border: "none", cursor: "pointer" }}>Annuler la course</button>
                ) : (
                  <>
                    <p>Un livreur a déjà <strong>accepté</strong> la course.<br /><br />Pour débloquer l'annulation :<br />1. Versez un dédommagement de <strong>1/3 du prix</strong> via Wave<br />2. Scannez le reçu pour validation IA</p>
                    <button type="button" onClick={() => navigate("/dedomagement", { state: { courseId: mission?.id, missionId: mission?.id, price: Number(mission?.price) || Number(mission?.finalPrice) || 0, driverPhone: driverData?.telephone || mission?.assignedLivreurPhone || "" } })}>Continuer vers le dédommagement</button>
                    <button type="button" onClick={() => setCancelHelpOpen(false)} style={{ width: "100%", marginTop: 4, padding: 6, border: "none", background: "transparent", color: "#9a3412", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>Fermer</button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}