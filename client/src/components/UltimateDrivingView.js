// src/components/UltimateDrivingView.js
// Navigation "tête haute" : le véhicule reste fixe au centre, la carte 3D (MapLibre) tourne dans le sens de la route.
import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { Volume2, VolumeX, X, Phone, Loader2, ChevronDown, MapPin } from "lucide-react";
import "./UltimateDrivingView.css";

import { getDriverMarkerIcon, getDriverIconFacing } from "../utils/driverIcons";

const MAP_STYLE = "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json";
const DEFAULT_CENTER = [-4.03, 5.348]; // [lng, lat]
const NAV_ZOOM = 18;
const NAV_PITCH = 0; // vue du dessus verrouillée (style "jeu")
// Le véhicule est affiché sous le centre de l'écran pour voir plus de route devant lui
const NAV_OFFSET_Y = 110;
const LOOK_AHEAD_M = 40; // la caméra s'oriente sur la route 40 m devant le véhicule

// ====================== HELPERS GÉO ======================
function getDistance(lat1, lon1, lat2, lon2) {
  const R = 6371000;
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

// Cap (0-360°, 0 = Nord) du point a vers le point b, en [lat, lng]
function bearingDeg(a, b) {
  if (!a || !b) return 0;
  const rad = Math.PI / 180;
  const dLon = (b[1] - a[1]) * rad;
  const y = Math.sin(dLon) * Math.cos(b[0] * rad);
  const x =
    Math.cos(a[0] * rad) * Math.sin(b[0] * rad) -
    Math.sin(a[0] * rad) * Math.cos(b[0] * rad) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function findClosestSegment(vehiclePos, route) {
  if (!vehiclePos || !route || route.length < 2) return null;
  let minDist = Infinity;
  let best = null;

  for (let i = 0; i < route.length - 1; i++) {
    const p1 = route[i];
    const p2 = route[i + 1];
    const A = vehiclePos[0] - p1[0];
    const B = vehiclePos[1] - p1[1];
    const C = p2[0] - p1[0];
    const D = p2[1] - p1[1];
    const lenSq = C * C + D * D;
    const param = Math.max(0, Math.min(1, lenSq !== 0 ? (A * C + B * D) / lenSq : 0));
    const point = [p1[0] + param * C, p1[1] + param * D];
    const dist = getDistance(vehiclePos[0], vehiclePos[1], point[0], point[1]);
    if (dist < minDist) {
      minDist = dist;
      best = { p1, p2, point, distance: dist, index: i };
    }
  }
  return best;
}

function remainingDistanceAlongRoute(vehiclePos, route, fromIndex) {
  if (!route || route.length < 2 || !vehiclePos) return 0;
  let total = 0;
  const start = Math.max(0, fromIndex || 0);
  if (route[start + 1]) {
    total += getDistance(vehiclePos[0], vehiclePos[1], route[start + 1][0], route[start + 1][1]);
  }
  for (let i = start + 1; i < route.length - 1; i++) {
    total += getDistance(route[i][0], route[i][1], route[i + 1][0], route[i + 1][1]);
  }
  return total;
}

// Partie de la route qu'il reste à parcourir : la ligne raccourcit au fil de l'avancée du véhicule
function trimRoute(vehiclePos, route) {
  if (!Array.isArray(route) || route.length < 2) return [];
  const c = vehiclePos ? findClosestSegment(vehiclePos, route) : null;
  if (!c) return route;
  const rest = route.slice(c.index + 1);
  // Hors itinéraire : on relie le véhicule à la route pour qu'elle reste visible
  const head = c.distance < 50 ? [c.point] : [vehiclePos, c.point];
  return [...head, ...rest];
}

// Point situé `meters` mètres plus loin le long d'une polyligne [[lat,lng]...]
function pointAlong(path, meters) {
  let left = meters;
  for (let i = 0; i < path.length - 1; i++) {
    const seg = getDistance(path[i][0], path[i][1], path[i + 1][0], path[i + 1][1]);
    if (seg > 0 && seg >= left) {
      const t = left / seg;
      return [
        path[i][0] + (path[i + 1][0] - path[i][0]) * t,
        path[i][1] + (path[i + 1][1] - path[i][1]) * t,
      ];
    }
    left -= seg;
  }
  return path[path.length - 1];
}

// Caméra : se cale sur le véhicule et tourne la carte pour que la route parte TOUJOURS devant lui (vers le haut).
// Le cap est pris sur la route 40 m plus loin (et non sur un seul segment, parfois minuscule ou en zigzag),
// en enchaînant sur le tronçon suivant : même au point de ramassage, la carte regarde déjà vers la livraison.
function getCameraTarget(vehiclePos, route, nextRoute) {
  const cur = trimRoute(vehiclePos, route);
  const nxt = Array.isArray(nextRoute) && nextRoute.length >= 2 ? nextRoute : [];
  const path = cur.length >= 2 ? (nxt.length ? [...cur, ...nxt.slice(1)] : cur) : trimRoute(vehiclePos, nxt);
  if (path.length < 2) return { point: vehiclePos, bearing: null };

  const origin = path[0]; // point de la route sous le véhicule (ou le véhicule lui-même s'il en est loin)
  const ahead = pointAlong(path, LOOK_AHEAD_M);
  const gap = getDistance(origin[0], origin[1], ahead[0], ahead[1]);
  return { point: origin, bearing: gap < 3 ? null : bearingDeg(origin, ahead) };
}

// Épingle (drapeau de livraison, ou colis pour un point de ramassage intermédiaire)
function buildPin(kind) {
  const el = document.createElement("div");
  el.className = `udv-dest-pin${kind === "stop" ? " udv-dest-pin--stop" : ""}`;
  const icon =
    kind === "stop"
      ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"/><path d="M3 8l9 5 9-5M12 13v8"/></svg>`
      : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M5 21V3" stroke="white" stroke-width="3" stroke-linecap="round"/><path d="M5 4h12l-3 4 3 4H5" fill="white"/></svg>`;
  el.innerHTML = `<div class="udv-dest-pin-head">${icon}</div><div class="udv-dest-pin-tip"></div>`;
  return el;
}

function toSafePos(pos) {
  if (!Array.isArray(pos) || pos.length < 2) return null;
  const lat = Number(pos[0]);
  const lng = Number(pos[1]);
  return Number.isFinite(lat) && Number.isFinite(lng) ? [lat, lng] : null;
}

const removedMaps = new WeakSet();
const isAlive = (m) => !!m && !removedMaps.has(m);

// ====================== MOTEUR VOCAL ======================
function useNavVoice(enabled) {
  const lastSpokenRef = useRef("");
  const lastTimeRef = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined" || !window.speechSynthesis) return undefined;
    // Certains navigateurs chargent les voix en différé : on force leur chargement
    window.speechSynthesis.getVoices();
    const noop = () => {};
    window.speechSynthesis.onvoiceschanged = noop;
    return () => { window.speechSynthesis.onvoiceschanged = null; };
  }, []);

  const speak = useCallback(
    (text, { force = false } = {}) => {
      if (!enabled || !text) return;
      if (typeof window === "undefined" || !window.speechSynthesis) return;

      const now = Date.now();
      if (!force && text === lastSpokenRef.current && now - lastTimeRef.current < 8000) return;
      if (!force && now - lastTimeRef.current < 4000) return;

      lastSpokenRef.current = text;
      lastTimeRef.current = now;

      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = "fr-FR";
        u.rate = 1.05;
        u.pitch = 1;
        u.volume = 1;

        const voices = window.speechSynthesis.getVoices();
        const fr =
          voices.find((v) => v.lang.startsWith("fr") && /Google|Thomas|Amelie|Marie/i.test(v.name)) ||
          voices.find((v) => v.lang.startsWith("fr"));
        if (fr) u.voice = fr;

        window.speechSynthesis.speak(u);
      } catch (e) {
        console.warn("Speech error:", e);
      }
    },
    [enabled]
  );

  const stop = useCallback(() => {
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }, []);

  return { speak, stop };
}

function formatDistanceVoice(meters) {
  if (meters >= 1000) {
    const km = (meters / 1000).toFixed(1).replace(".0", "");
    return `${km} kilomètre${km === "1" ? "" : "s"}`;
  }
  const m = Math.round(meters / 10) * 10;
  return `${m} mètres`;
}

// ====================== COMPOSANT PRINCIPAL ======================
export default function UltimateDrivingView({
  userPos,
  vehiclePosition, // ancien nom de la prop, toujours accepté
  destPos, // prochain arrêt (ramassage, puis livraison)
  finalDestPos, // destination finale (livraison) : affichée en plus tant que le ramassage n'est pas fait
  route, // tronçon en cours (livreur → prochain arrêt)
  nextRoute, // tronçon suivant (ramassage → livraison), tracé en pointillés
  remainingDistance,
  estimatedTime,
  vehicleType,
  courseMode,
  destinationLabel = "destination",
  courseInfo = null, // { statusLabel, price, stopLabel, clientName, phone, modeLabel } : résumé de la course
  actions = [], // boutons d'étape : [{ key, label, variant, onClick, disabled, loading }]
  notice = null, // { text, tone: "warn" | "ok" } : message au-dessus des boutons
  onClose,
}) {
  const [manualOffset, setManualOffset] = useState(0);
  const [voiceOn, setVoiceOn] = useState(true);
  const [hudInstruction, setHudInstruction] = useState("Navigation active");
  const [map, setMap] = useState(null);
  const [styleReady, setStyleReady] = useState(false);
  const [sheetCollapsed, setSheetCollapsed] = useState(false);
  const [sheetH, setSheetH] = useState(0);
  const [viewH, setViewH] = useState(() => (typeof window !== "undefined" ? window.innerHeight : 700));

  const rootRef = useRef(null);
  const sheetRef = useRef(null);
  const containerRef = useRef(null);
  const destMarkerRef = useRef(null);
  const startedRef = useRef(false);
  const arrivedRef = useRef(false);
  const lastAnnounceDistRef = useRef(null);

  const { speak, stop } = useNavVoice(voiceOn);

  // --- Positions validées ---
  const rawPos = userPos ?? vehiclePosition;
  const vLat = Array.isArray(rawPos) ? Number(rawPos[0]) : NaN;
  const vLng = Array.isArray(rawPos) ? Number(rawPos[1]) : NaN;
  const vehiclePos = useMemo(
    () => (Number.isFinite(vLat) && Number.isFinite(vLng) ? [vLat, vLng] : null),
    [vLat, vLng]
  );
  const safeDest = toSafePos(destPos);
  const dLat = safeDest?.[0];
  const dLng = safeDest?.[1];

  // La route change d'identité à chaque rendu du parent : on la lit via une ref
  // et on ne réagit qu'à un vrai changement (signature)
  const routeRef = useRef(route);
  routeRef.current = route;
  const nextRouteRef = useRef(nextRoute);
  nextRouteRef.current = nextRoute;
  const sigOf = (r) =>
    Array.isArray(r) && r.length >= 2
      ? `${r.length}|${r[0][0]}|${r[0][1]}|${r[r.length - 1][0]}|${r[r.length - 1][1]}`
      : "";
  const hasRoute = Array.isArray(route) && route.length >= 2;
  const routeSig = sigOf(route);
  const nextSig = sigOf(nextRoute);

  const safeFinal = toSafePos(finalDestPos);
  const fLat = safeFinal?.[0];
  const fLng = safeFinal?.[1];
  // La destination finale n'est dessinée à part que si elle est différente du prochain arrêt
  const hasFinal =
    Number.isFinite(fLat) && Number.isFinite(fLng) &&
    (!safeDest || getDistance(fLat, fLng, dLat, dLng) > 15);

  // ------- PANNEAU D'INFOS : sa hauteur réelle décale le véhicule et remonte les contrôles -------
  const hasSheet = !!courseInfo || (Array.isArray(actions) && actions.length > 0);
  useEffect(() => {
    const onResize = () => setViewH(window.innerHeight);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const el = sheetRef.current;
    if (!el) {
      setSheetH(0);
      rootRef.current?.style.setProperty("--udv-sheet-h", "0px");
      return undefined;
    }
    const measure = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      rootRef.current?.style.setProperty("--udv-sheet-h", `${h}px`);
      setSheetH(h);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasSheet]);

  // Le véhicule reste dans la zone visible, au-dessus du panneau (par défaut NAV_OFFSET_Y sous le centre)
  const navOffsetY = useMemo(() => {
    const maxY = viewH - sheetH - 56 - viewH / 2;
    return Math.round(Math.min(NAV_OFFSET_Y, maxY));
  }, [viewH, sheetH]);

  // ------- INIT CARTE -------
  useEffect(() => {
    if (!containerRef.current) return undefined;
    const instance = new maplibregl.Map({
      container: containerRef.current,
      style: MAP_STYLE,
      center: vehiclePos ? [vehiclePos[1], vehiclePos[0]] : DEFAULT_CENTER,
      zoom: NAV_ZOOM,
      pitch: NAV_PITCH,
      maxPitch: 0, // l'inclinaison ne peut jamais quitter la vue du dessus
      bearing: 0,
      interactive: false, // la caméra suit le véhicule, pas de manipulation
      attributionControl: false,
      antialias: true,
    });
    instance.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-left");
    const onLoad = () => setStyleReady(true);
    instance.on("load", onLoad);
    setMap(instance);

    return () => {
      instance.off("load", onLoad);
      removedMaps.add(instance);
      instance.remove();
      setMap(null);
      setStyleReady(false);
    };
    // La carte n'est créée qu'une fois : la suite est pilotée par les effets ci-dessous
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------- ITINÉRAIRE COMPLET : bande large + bordure blanche + trait central en pointillé -------
  // Tronçon en cours : bande bleue.  Tronçon suivant : même style en indigo, dessous.
  // Les deux sont raccourcis à chaque position du véhicule : ils restent à jour pendant tout le parcours.
  useEffect(() => {
    if (!isAlive(map) || !styleReady) return;
    const toLine = (positions) => ({
      type: "FeatureCollection",
      features:
        positions.length >= 2
          ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: positions.map((p) => [p[1], p[0]]) } }]
          : [],
    });
    const current = toLine(trimRoute(vehiclePos, routeRef.current));
    const next = toLine(Array.isArray(nextRouteRef.current) ? nextRouteRef.current : []);

    const nextSource = map.getSource("route-next");
    const source = map.getSource("route");
    if (source && nextSource) {
      source.setData(current);
      nextSource.setData(next);
      return;
    }

    // Largeurs en pixels à NAV_ZOOM, proportionnelles au zoom (la route reste collée à la largeur des rues)
    const w = (px) => ["interpolate", ["exponential", 1.5], ["zoom"], 14, px * 0.3, 18, px, 20, px * 1.9];
    const round = { "line-join": "round", "line-cap": "round" };
    const butt = { "line-join": "round", "line-cap": "butt" };

    const addRoad = (prefix, src, band, opacity) => {
      map.addLayer({ id: `${prefix}-casing`, type: "line", source: src, layout: round, paint: { "line-color": "#ffffff", "line-width": w(34), "line-opacity": 1 } });
      map.addLayer({ id: `${prefix}-band`, type: "line", source: src, layout: round, paint: { "line-color": band, "line-width": w(24), "line-opacity": opacity } });
      map.addLayer({ id: `${prefix}-center`, type: "line", source: src, layout: butt, paint: { "line-color": "#ffffff", "line-width": w(3), "line-opacity": 0.95, "line-dasharray": [2.4, 2.4] } });
    };

    if (!nextSource) {
      map.addSource("route-next", { type: "geojson", data: next });
      addRoad("route-next", "route-next", "#6366f1", 0.92);
    }
    if (!source) {
      map.addSource("route", { type: "geojson", data: current });
      // halo lumineux discret sous la bande
      map.addLayer({ id: "route-glow", type: "line", source: "route", layout: round, paint: { "line-color": "#00ccff", "line-width": w(52), "line-opacity": 0.28, "line-blur": 8 } });
      addRoad("route", "route", "#2563eb", 0.97);
    }
  }, [map, styleReady, vehiclePos, routeSig, nextSig]);

  // ------- MARQUEURS : prochain arrêt + destination finale -------
  // Quand une destination finale existe (colis pas encore récupéré), le prochain arrêt est un point de ramassage (colis).
  useEffect(() => {
    if (!isAlive(map) || !Number.isFinite(dLat) || !Number.isFinite(dLng)) return undefined;
    const marker = new maplibregl.Marker({ element: buildPin(hasFinal ? "stop" : "flag"), anchor: "bottom" })
      .setLngLat([dLng, dLat])
      .addTo(map);
    destMarkerRef.current = marker;
    return () => {
      marker.remove();
      destMarkerRef.current = null;
    };
  }, [map, dLat, dLng, hasFinal]);

  useEffect(() => {
    if (!isAlive(map) || !hasFinal) return undefined;
    const marker = new maplibregl.Marker({ element: buildPin("flag"), anchor: "bottom" })
      .setLngLat([fLng, fLat])
      .addTo(map);
    return () => marker.remove();
  }, [map, hasFinal, fLat, fLng]);

  // ------- CAMÉRA : suit le véhicule, carte tournée dans le sens de la route -------
  const lastBearingRef = useRef(0);
  useEffect(() => {
    if (!isAlive(map) || !vehiclePos) return;
    const { point, bearing } = getCameraTarget(vehiclePos, routeRef.current, nextRouteRef.current);
    if (bearing != null) lastBearingRef.current = bearing;
    map.easeTo({
      center: [point[1], point[0]],
      bearing: lastBearingRef.current - manualOffset,
      pitch: NAV_PITCH,
      zoom: NAV_ZOOM,
      offset: [0, navOffsetY],
      duration: 600,
      essential: true,
    });
  }, [map, vehiclePos, routeSig, nextSig, manualOffset, navOffsetY]);

  // ------- NOUVEAU PROCHAIN ARRÊT (ramassage → livraison) : on repart à zéro -------
  const lastTargetRef = useRef(null);
  useEffect(() => {
    const key = Number.isFinite(dLat) && Number.isFinite(dLng) ? `${dLat.toFixed(6)},${dLng.toFixed(6)}` : null;
    const prev = lastTargetRef.current;
    lastTargetRef.current = key;
    if (!key || !prev || prev === key) return;
    arrivedRef.current = false;
    lastAnnounceDistRef.current = null;
    setHudInstruction("Navigation active");
    speak(`Nouvelle direction : ${destinationLabel}.`, { force: true });
    // seul un changement de cible déclenche cette réinitialisation
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dLat, dLng]);

  // ------- ANNONCE DE DÉMARRAGE -------
  useEffect(() => {
    if (startedRef.current) return;
    if (!vehiclePos || !hasRoute) return;
    startedRef.current = true;
    speak(`Navigation démarrée. Direction ${destinationLabel}. Suivez l'itinéraire.`, { force: true });
  }, [vehiclePos, hasRoute, destinationLabel, speak]);

  // ------- INSTRUCTIONS HUD + VOIX -------
  useEffect(() => {
    const r = routeRef.current;
    if (!vehiclePos || !Array.isArray(r) || r.length < 2) return;

    const closest = findClosestSegment(vehiclePos, r);
    // Distance restante du tronçon EN COURS (0 est une vraie valeur : on est arrivé)
    const remainM = remainingDistanceAlongRoute(vehiclePos, r, closest?.index ?? 0);

    if (remainM < 40 && !arrivedRef.current) {
      arrivedRef.current = true;
      setHudInstruction("Vous êtes arrivé");
      speak(`Vous êtes arrivé à ${destinationLabel}.`, { force: true });
      return;
    }

    const thresholds = [2000, 1000, 500, 200, 100];
    for (const t of thresholds) {
      if (remainM <= t + 30 && remainM > t - 40) {
        if (lastAnnounceDistRef.current === t) break;
        lastAnnounceDistRef.current = t;
        const phrase = `Dans ${formatDistanceVoice(t)}, ${destinationLabel}.`;
        setHudInstruction(phrase);
        speak(phrase);
        break;
      }
    }

    if (remainM >= 40) {
      setHudInstruction(`Reste ${formatDistanceVoice(remainM)} · ${Math.ceil(estimatedTime || 0)} min`);
    }
  }, [vehiclePos, routeSig, remainingDistance, estimatedTime, destinationLabel, speak]);

  useEffect(() => () => stop(), [stop]);

  // Même véhicule que sur les cartes client / livreur, tourné pour regarder vers le haut de l'écran
  const vehicleIcon = getDriverMarkerIcon(vehicleType, courseMode);
  const vehicleRotation = -getDriverIconFacing(vehicleIcon);

  const toggleVoice = () => {
    if (voiceOn) {
      stop();
      setVoiceOn(false);
    } else {
      setVoiceOn(true);
      speak("Guidage vocal activé.", { force: true });
    }
  };

  return (
    <div className="driving-view-container" ref={rootRef}>
      {/* HUD haut */}
      <div className="hud-top">
        <div className="hud-direction-icon">↑</div>
        <div className="hud-info">
          <div className="hud-instruction">{hudInstruction}</div>
          <div className="hud-metrics">
            {parseFloat(remainingDistance || 0).toFixed(1)} km • {Math.ceil(estimatedTime || 0)} min
          </div>
        </div>
        <button
          type="button"
          className="hud-voice-btn"
          onClick={toggleVoice}
          aria-label={voiceOn ? "Couper le son" : "Activer le son"}
        >
          {voiceOn ? <Volume2 size={22} /> : <VolumeX size={22} />}
        </button>
        {typeof onClose === "function" && (
          <button
            type="button"
            className="hud-close-btn"
            onClick={() => {
              stop();
              onClose();
            }}
            aria-label="Fermer la navigation"
          >
            <X size={22} />
          </button>
        )}
      </div>

      {/* Calibration boussole */}
      <div className="calibration-panel">
        <button type="button" onClick={() => setManualOffset((prev) => prev - 15)} className="btn-calibrate">↺</button>
        <div className="angle-label">{manualOffset}°</div>
        <button type="button" onClick={() => setManualOffset((prev) => prev + 15)} className="btn-calibrate">↻</button>
        <button type="button" onClick={() => setManualOffset(0)} className="btn-calibrate reset">⟲</button>
      </div>

      {/* Carte 3D */}
      <div className="map-viewport" ref={containerRef} />

      {/* Véhicule fixe (la carte tourne autour de lui) */}
      <div className="vehicle-anchor" style={{ top: `calc(50% + ${navOffsetY}px)` }}>
        <div className="vehicle-glow" />
        <img src={vehicleIcon} alt="vehicle" className="vehicle-icon" style={{ transform: `rotate(${vehicleRotation}deg)` }} />
      </div>

      {/* Infos de la course + boutons d'étape : plus besoin de quitter la navigation */}
      {hasSheet && (
        <div className="udv-sheet" ref={sheetRef}>
          {courseInfo && (
            <button
              type="button"
              className="udv-sheet-toggle"
              onClick={() => setSheetCollapsed((v) => !v)}
              aria-label={sheetCollapsed ? "Afficher les infos de la course" : "Masquer les infos de la course"}
            >
              <span className="udv-sheet-grip" />
              <ChevronDown size={16} className={`udv-sheet-chevron ${sheetCollapsed ? "is-collapsed" : ""}`} />
            </button>
          )}

          {courseInfo && (
            <div className="udv-course-top">
              <span className="udv-chip">{courseInfo.statusLabel}</span>
              {Number(courseInfo.price) > 0 && <span className="udv-price">{Number(courseInfo.price).toLocaleString("fr-FR")} F</span>}
            </div>
          )}

          {courseInfo && !sheetCollapsed && (
            <div className="udv-info">
              {courseInfo.clientName ? (
                <div className="udv-info-row">
                  <span className="udv-info-label">Client</span>
                  <span className="udv-info-value">{courseInfo.clientName}</span>
                </div>
              ) : null}
              <div className="udv-info-row">
                <span className="udv-info-label">{courseInfo.stopLabel || "Destination"}</span>
                <span className="udv-info-value">
                  <MapPin size={13} className="udv-info-pin" /> {destinationLabel}
                </span>
              </div>
              {courseInfo.modeLabel ? (
                <div className="udv-info-row">
                  <span className="udv-info-label">Mode</span>
                  <span className="udv-info-value">{courseInfo.modeLabel}</span>
                </div>
              ) : null}
            </div>
          )}

          {notice?.text && <div className={`udv-notice udv-notice--${notice.tone === "ok" ? "ok" : "warn"}`}>{notice.text}</div>}

          <div className="udv-actions">
            {courseInfo?.phone ? (
              <a className="udv-btn udv-btn--call" href={`tel:${courseInfo.phone}`} aria-label="Appeler le client">
                <Phone size={18} />
              </a>
            ) : null}
            {actions.map((a) => (
              <button
                key={a.key}
                type="button"
                className={`udv-btn udv-btn--${a.variant || "primary"}`}
                disabled={a.disabled}
                onClick={a.onClick}
              >
                {a.loading ? <Loader2 size={18} className="udv-spin" /> : a.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}