// src/components/Map3D/MapLibreInner.jsx
import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { getDriverMarkerIcon, getDriverIconFacing } from "../../utils/driverIcons";

const MAP_STYLES = {
  voyager: "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json",
  bright: "https://basemaps.cartocdn.com/gl/bright-gl-style/style.json",
  demo: "https://demotiles.maplibre.org/style.json",
};

const DEFAULT_CENTER = [-4.03, 5.348]; // [lng, lat]
const PITCH = 0; // Vue du dessus par défaut
const SIDE_INSET = 40;
const MANUAL_HOLD_MS = 12000; // après un geste manuel sur la carte, pas de recadrage automatique pendant 12 s
const ZOOM_TOLERANCE = 1.2; // écart de zoom toléré avant de recadrer

// ---------- Styles des marqueurs propres et épurés ----------
const MARKER_STYLE_ID = "map3d-marker-styles";

function ensureMarkerStyles() {
  if (typeof document === "undefined" || document.getElementById(MARKER_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = MARKER_STYLE_ID;
  style.textContent = `
    @keyframes m3dPulse {
      0%   { transform: translate(-50%, -50%) scale(0.8); opacity: 1; }
      100% { transform: translate(-50%, -50%) scale(2.6); opacity: 0; }
    }
    .m3d-client { width: 17px; height: 17px; z-index: 20; position: relative; }
    .m3d-client-pulse {
      position: absolute; left: 50%; top: 50%; width: 36px; height: 36px;
      transform: translate(-50%, -50%); border-radius: 50%; background: rgba(37, 99, 235, 0.3);
      animation: m3dPulse 1.8s ease-out infinite; pointer-events: none;
    }
    .m3d-client-dot {
      position: absolute; left: 50%; top: 50%; width: 13px; height: 13px;
      transform: translate(-50%, -50%); border-radius: 50%; background: #2563eb;
      border: 3px solid #fff; box-shadow: 0 4px 10px rgba(37,99,235,0.6);
      box-sizing: content-box;
    }
    .m3d-dest { width: 32px; height: 44px; z-index: 19; position: relative; }
    .m3d-dest-pin {
      position: absolute; left: 4px; top: 0; width: 24px; height: 24px;
      border-radius: 50%; background: linear-gradient(145deg, #ff6a2b 0%, #e11d48 100%);
      border: 3px solid #fff; box-shadow: 0 4px 12px rgba(225,29,72,0.6);
      display: flex; align-items: center; justify-content: center; box-sizing: border-box;
    }
    .m3d-dest-tip {
      position: absolute; left: 50%; bottom: 0; transform: translateX(-50%);
      width: 0; height: 0; border-left: 6px solid transparent;
      border-right: 6px solid transparent; border-top: 12px solid #e11d48;
    }
    .m3d-pickup .m3d-dest-pin {
      background: linear-gradient(145deg, #6366f1 0%, #4338ca 100%);
      box-shadow: 0 4px 12px rgba(67,56,202,0.6);
    }
    .m3d-pickup .m3d-dest-tip { border-top-color: #4338ca; }
    .m3d-dest-label {
      position: absolute; left: 50%; top: 48px; transform: translateX(-50%);
      background: #0f172a; color: #fff; font: 900 10px system-ui, sans-serif;
      padding: 3px 8px; border-radius: 6px; white-space: nowrap;
      box-shadow: 0 3px 8px rgba(0,0,0,0.3); pointer-events: none;
    }
    .m3d-driver { width: 55px; height: 55px; z-index: 25; display: flex; align-items: center; justify-content: center; }
    .m3d-driver img {
      width: 100%; height: 100%; object-fit: contain; display: block;
      filter: drop-shadow(0 3px 6px rgba(0,0,0,0.3)); pointer-events: none;
      transition: transform 0.3s ease-out;
    }
  `;
  document.head.appendChild(style);
}

// ---------- Helpers ----------
const removedMaps = new WeakSet();
const isAlive = (m) => !!m && !removedMaps.has(m);

function normalizePosition(pos) {
  if (!pos) return null;
  if (Array.isArray(pos) && pos.length >= 2) {
    const lat = Number(pos[0]);
    const lng = Number(pos[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return [lat, lng];
    return null;
  }
  if (typeof pos === "object") {
    if (pos.location?.lat != null && pos.location?.lng != null) {
      const lat = Number(pos.location.lat);
      const lng = Number(pos.location.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) return [lat, lng];
    }
    if (pos.lat != null && pos.lng != null) {
      const lat = Number(pos.lat);
      const lng = Number(pos.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) return [lat, lng];
    }
    if (pos.latitude != null && pos.longitude != null) {
      const lat = Number(pos.latitude);
      const lng = Number(pos.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lng)) return [lat, lng];
    }
  }
  return null;
}

function extractCoords(d) {
  if (!d) return null;
  if (Array.isArray(d) && d.length >= 2) {
    const lat = Number(d[0]);
    const lng = Number(d[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return [lat, lng];
    return null;
  }
  let lat = null;
  let lng = null;
  if (d.location?.lat != null && d.location?.lng != null) {
    lat = Number(d.location.lat);
    lng = Number(d.location.lng);
  } else if (d.lat != null && d.lng != null) {
    lat = Number(d.lat);
    lng = Number(d.lng);
  } else if (d.latitude != null && d.longitude != null) {
    lat = Number(d.latitude);
    lng = Number(d.longitude);
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return [lat, lng];
}

function buildClientElement() {
  const el = document.createElement("div");
  el.className = "m3d-client";
  el.innerHTML = `
    <div class="m3d-client-pulse"></div>
    <div class="m3d-client-dot"></div>
  `;
  return el;
}

function buildDestElement() {
  const el = document.createElement("div");
  el.className = "m3d-dest";
  el.innerHTML = `
    <div class="m3d-dest-pin">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
        <path d="M5 21V3" stroke="white" stroke-width="3" stroke-linecap="round"/>
        <path d="M5 4h12l-3 4 3 4H5" fill="white"/>
      </svg>
    </div>
    <div class="m3d-dest-tip"></div>
  `;
  return el;
}

function buildPickupElement() {
  const el = document.createElement("div");
  el.className = "m3d-dest m3d-pickup";
  el.innerHTML = `
    <div class="m3d-dest-pin">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round">
        <path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"/>
        <path d="M3 8l9 5 9-5M12 13v8"/>
      </svg>
    </div>
    <div class="m3d-dest-tip"></div>
  `;
  return el;
}

function buildDriverElement(imgSrc, rotation = 0, onClick = null) {
  const facing = getDriverIconFacing(imgSrc);
  const el = document.createElement("div");
  el.className = "m3d-driver";
  
  if (onClick) {
    el.style.pointerEvents = "auto";
    el.style.cursor = "pointer";
    el.onclick = (e) => {
      e.stopPropagation();
      onClick();
    };
  }

  const img = document.createElement("img");
  img.src = imgSrc;
  img.alt = "vehicule";
  img.style.transform = `rotate(${rotation - facing}deg)`;
  el.appendChild(img);
  return el;
}

function syncLabel(marker, text) {
  const el = marker?.getElement();
  if (!el) return;
  let label = el.querySelector(".m3d-dest-label");
  if (text) {
    if (!label) {
      label = document.createElement("div");
      label.className = "m3d-dest-label";
      el.appendChild(label);
    }
    label.textContent = text;
  } else if (label) {
    label.remove();
  }
}

export default function MapLibreInner({
  userPos,
  destPos,
  pickupPos = null,
  route,
  drivers = [],
  recenterRequest = null,
  controlsTopOffset = 135,
  topInset = 120,
  bottomInset = 400,
  destBadge = "",
  pickupBadge = "",
  fitToDrivers = true,
  followEnabled = true,
  fitPaused = false,
  recenterTick = 0,
  onUserMove = null,
  onDriverClick = null,
  routeColor = "#10b981",
  pitch = PITCH,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const clientMarkerRef = useRef(null);
  const destMarkerRef = useRef(null);
  const pickupMarkerRef = useRef(null);
  const driverMarkersRef = useRef(new Map());

  const [map, setMap] = useState(null);
  const [styleReady, setStyleReady] = useState(false);
  const [resizeTick, setResizeTick] = useState(0);
  const manualUntilRef = useRef(0);
  const lastFitRef = useRef(null);

  const userCoords = normalizePosition(userPos);
  const destCoords = normalizePosition(destPos);
  const pickCoords = normalizePosition(pickupPos);

  const userLat = userCoords?.[0];
  const userLng = userCoords?.[1];
  const destLat = destCoords?.[0];
  const destLng = destCoords?.[1];
  const pickLat = pickCoords?.[0];
  const pickLng = pickCoords?.[1];
  
  const hasUser = Number.isFinite(userLat) && Number.isFinite(userLng);
  const hasDest = Number.isFinite(destLat) && Number.isFinite(destLng);
  const hasPickup = Number.isFinite(pickLat) && Number.isFinite(pickLng);

  const userLngLatRef = useRef(null);
  const destLngLatRef = useRef(null);
  const pickLngLatRef = useRef(null);
  userLngLatRef.current = hasUser ? [userLng, userLat] : null;
  destLngLatRef.current = hasDest ? [destLng, destLat] : null;
  pickLngLatRef.current = hasPickup ? [pickLng, pickLat] : null;

  const fitKey = (() => {
    const pts = [];
    if (hasUser) pts.push([userLng, userLat]);
    if (hasPickup) pts.push([pickLng, pickLat]);
    if (hasDest) pts.push([destLng, destLat]);
    if (fitToDrivers) {
      (drivers || []).forEach((d) => {
        const c = extractCoords(d);
        if (c) pts.push([c[1], c[0]]);
      });
    }
    return pts.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join("|");
  })();

  const initialCenterRef = useRef(hasUser ? [userLng, userLat] : DEFAULT_CENTER);

  useEffect(() => {
    ensureMarkerStyles();
    if (!containerRef.current || mapRef.current) return undefined;

    const instance = new maplibregl.Map({
      container: containerRef.current,
      style: MAP_STYLES.voyager,
      center: initialCenterRef.current,
      zoom: 14,
      pitch: pitch,
      bearing: 0,
      antialias: true,
      attributionControl: false,
    });

    instance.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
    instance.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-left");

    const onLoad = () => setStyleReady(true);
    instance.on("load", onLoad);

    mapRef.current = instance;
    setMap(instance);

    return () => {
      instance.off("load", onLoad);
      removedMaps.add(instance);
      instance.remove();
      mapRef.current = null;
      setMap(null);
      setStyleReady(false);
    };
  }, [pitch]);

  useEffect(() => {
    if (!isAlive(map) || !hasUser) return undefined;
    const marker = new maplibregl.Marker({ element: buildClientElement(), anchor: "center" })
      .setLngLat(userLngLatRef.current)
      .addTo(map);
    clientMarkerRef.current = marker;
    return () => {
      marker.remove();
      clientMarkerRef.current = null;
    };
  }, [map, hasUser]);

  useEffect(() => {
    if (clientMarkerRef.current && hasUser) {
      clientMarkerRef.current.setLngLat([userLng, userLat]);
    }
  }, [map, hasUser, userLat, userLng]);

  useEffect(() => {
    if (!isAlive(map) || !hasDest) return undefined;
    const marker = new maplibregl.Marker({ element: buildDestElement(), anchor: "bottom" })
      .setLngLat(destLngLatRef.current)
      .addTo(map);
    destMarkerRef.current = marker;
    syncLabel(marker, destBadge);
    return () => {
      marker.remove();
      destMarkerRef.current = null;
    };
  }, [map, hasDest, destBadge]);

  useEffect(() => {
    if (destMarkerRef.current && hasDest) {
      destMarkerRef.current.setLngLat([destLng, destLat]);
    }
  }, [map, hasDest, destLat, destLng]);

  useEffect(() => {
    syncLabel(destMarkerRef.current, destBadge);
  }, [map, hasDest, destBadge]);

  useEffect(() => {
    if (!isAlive(map) || !hasPickup) return undefined;
    const marker = new maplibregl.Marker({ element: buildPickupElement(), anchor: "bottom" })
      .setLngLat(pickLngLatRef.current)
      .addTo(map);
    pickupMarkerRef.current = marker;
    syncLabel(marker, pickupBadge);
    return () => {
      marker.remove();
      pickupMarkerRef.current = null;
    };
  }, [map, hasPickup, pickupBadge]);

  useEffect(() => {
    if (pickupMarkerRef.current && hasPickup) {
      pickupMarkerRef.current.setLngLat([pickLng, pickLat]);
    }
  }, [map, hasPickup, pickLat, pickLng]);

  useEffect(() => {
    syncLabel(pickupMarkerRef.current, pickupBadge);
  }, [map, hasPickup, pickupBadge]);

  useEffect(() => {
    if (!isAlive(map)) return;
    const store = driverMarkersRef.current;
    const seen = new Set();

    (drivers || []).forEach((d, index) => {
      const coords = extractCoords(d);
      if (!coords) return;
      const iconSrc = d.iconUrl || getDriverMarkerIcon(d.typeVehicule || d.vehicleType, d.modeVtc);
      const key = `${d.id ?? index}|${iconSrc}`;
      seen.add(key);

      const existing = store.get(key);
      if (existing) {
        existing.setLngLat([coords[1], coords[0]]);
        const img = existing.getElement()?.querySelector("img");
        if (img && Number.isFinite(d.rotation)) {
          img.style.transform = `rotate(${d.rotation - getDriverIconFacing(iconSrc)}deg)`;
        }
      } else {
        const marker = new maplibregl.Marker({
          element: buildDriverElement(
            iconSrc, 
            Number.isFinite(d.rotation) ? d.rotation : 0,
            onDriverClick ? () => onDriverClick(d) : null
          ),
          anchor: "center",
        })
          .setLngLat([coords[1], coords[0]])
          .addTo(map);
        store.set(key, marker);
      }
    });

    store.forEach((marker, key) => {
      if (!seen.has(key)) {
        marker.remove();
        store.delete(key);
      }
    });
  }, [map, drivers, onDriverClick]);

  useEffect(() => {
    const store = driverMarkersRef.current;
    return () => {
      store.forEach((marker) => marker.remove());
      store.clear();
    };
  }, [map]);

  useEffect(() => {
    if (!isAlive(map) || !styleReady) return;

    const coordinates = Array.isArray(route) && route.length >= 2 ? route.map((p) => [p[1], p[0]]) : [];
    const data = {
      type: "FeatureCollection",
      features: coordinates.length
        ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } }]
        : [],
    };

    const source = map.getSource("route");
    if (source) {
      source.setData(data);
      if (map.getLayer("route-line")) map.setPaintProperty("route-line", "line-color", routeColor);
      return;
    }

    map.addSource("route", { type: "geojson", data });
    map.addLayer({
      id: "route-casing",
      type: "line",
      source: "route",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#ffffff", "line-width": 8, "line-opacity": 0.95 },
    });
    map.addLayer({
      id: "route-line",
      type: "line",
      source: "route",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": routeColor, "line-width": 5, "line-opacity": 1 },
    });
  }, [map, styleReady, route, routeColor]);

  useEffect(() => {
    if (!isAlive(map)) return undefined;
    const handler = (e) => {
      if (e && e.originalEvent) manualUntilRef.current = Date.now() + MANUAL_HOLD_MS;
    };
    const events = ["dragstart", "zoomstart", "rotatestart", "pitchstart"];
    events.forEach((n) => map.on(n, handler));
    return () => events.forEach((n) => map.off(n, handler));
  }, [map]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    let first = true;
    const ro = new ResizeObserver(() => {
      if (first) { first = false; return; }
      setResizeTick((t) => t + 1);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!isAlive(map) || !onUserMove) return undefined;
    const handler = (e) => { if (e && e.originalEvent) onUserMove(); };
    const events = ["dragstart", "zoomstart", "rotatestart", "pitchstart"];
    events.forEach((n) => map.on(n, handler));
    return () => events.forEach((n) => map.off(n, handler));
  }, [map, onUserMove]);

  useEffect(() => {
    if (!isAlive(map)) return;
    const el = map.getContainer().querySelector(".maplibregl-ctrl-top-right");
    if (el) el.style.marginTop = `${controlsTopOffset}px`;
  }, [map, controlsTopOffset]);

  useEffect(() => {
    if (!isAlive(map) || !Array.isArray(recenterRequest)) return;
    const [lat, lng] = recenterRequest;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    map.flyTo({ center: [lng, lat], zoom: 15, pitch: pitch, duration: 800 });
  }, [map, recenterRequest, pitch]);

  // ✅ LES DÉPENDANCES MANQUANTES ONT ÉTÉ AJOUTÉES ICI
  useEffect(() => {
    if (!isAlive(map) || !followEnabled || fitPaused || !fitKey) return undefined;

    const el = map.getContainer();
    const W = el.clientWidth;
    const H = el.clientHeight;
    if (!W || !H) return undefined;

    const pts = fitKey.split("|").map((s) => s.split(",").map(Number));

    const maxV = Math.max(0, H - 130);
    let top = topInset;
    let bottom = bottomInset;
    if (top + bottom > maxV) {
      const k = maxV / (top + bottom);
      top *= k;
      bottom *= k;
    }
    const padding = { top, bottom, left: SIDE_INSET, right: SIDE_INSET };

    const struct = `${hasUser}|${hasPickup}|${hasDest}|${fitToDrivers ? (drivers || []).length : 0}|${pitch}`;
    const insetsKey = `${Math.round(top)}|${Math.round(bottom)}|${W}x${H}`;
    const last = lastFitRef.current;
    const isFirst = !last;
    const recenterForced = !!last && last.tick !== recenterTick;
    const forced = isFirst || recenterForced || last.struct !== struct || last.insetsKey !== insetsKey;

    if (Date.now() < manualUntilRef.current && !recenterForced) return undefined;

    const inSafeArea = (p) => {
      const q = map.project(p);
      return q.x >= padding.left && q.x <= W - padding.right && q.y >= padding.top && q.y <= H - padding.bottom;
    };
    const allVisible = pts.every(inSafeArea);
    const duration = isFirst ? 0 : 800;

    if (pts.length === 1) {
      lastFitRef.current = { struct, insetsKey, tick: recenterTick };
      if (!forced && allVisible) return undefined;
      const z = map.getZoom();
      map.easeTo({
        center: pts[0],
        zoom: isFirst || recenterForced || z < 13 ? 14 : z,
        pitch,
        bearing: 0,
        offset: [0, (top - bottom) / 2],
        duration,
      });
      return undefined;
    }

    const bounds = pts.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]));
    const cam = map.cameraForBounds(bounds, { padding, maxZoom: 16 });
    lastFitRef.current = { struct, insetsKey, tick: recenterTick };

    if (!forced && allVisible && cam && Math.abs(cam.zoom - map.getZoom()) < ZOOM_TOLERANCE) {
      return undefined;
    }

    map.fitBounds(bounds, { padding, maxZoom: 16, duration, pitch, bearing: 0 });
    return undefined;
  }, [
    map, fitKey, topInset, bottomInset, followEnabled, fitPaused, recenterTick, pitch, resizeTick, fitToDrivers,
    hasUser, hasPickup, hasDest, drivers // ✅ Ajoutés ici pour supprimer le warning
  ]);

  return (
    <div
      ref={containerRef}
      style={{ width: "100%", height: "100%", position: "absolute", inset: 0 }}
    />
  );
}