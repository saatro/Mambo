import { useCallback, useEffect, useRef, useState } from "react";
// Le préfixe « ! » empêche Babel (Create React App) de retranspiler mapbox-gl : sinon son
// worker est cassé (erreurs « Cannot read properties of undefined » à chaque tuile).
// eslint-disable-next-line import/no-webpack-loader-syntax
import mapboxgl from "!mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { getDriverMarkerIcon, getDriverIconFacing } from "../../utils/driverIcons";

const FORCE_OSM_FALLBACK = true;
const FALLBACK_ACCESS_TOKEN = "pk.mambo.local-fallback";

const MAPBOX_TOKEN = (
  process.env.REACT_APP_MAPBOX_TOKEN ||
  process.env.VITE_MAPBOX_TOKEN ||
  ""
).trim();

const MAP_STYLES = {
  streets: "mapbox://styles/mapbox/streets-v12",
  voyager: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
};

const OSM_RASTER_FALLBACK_STYLE = {
  version: 8,
  sources: {
    osm: {
      type: "raster",
      tiles: [
        "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        "https://a.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png",
        "https://b.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png",
      ],
      tileSize: 256,
      attribution: "© OpenStreetMap",
    },
  },
  layers: [
    {
      id: "osm-tiles",
      type: "raster",
      source: "osm",
      minzoom: 0,
      maxzoom: 19,
    },
  ],
};

const DEFAULT_CENTER = [-4.03, 5.348];
const PITCH = 20;
const SIDE_INSET = 40;
const MANUAL_HOLD_MS = 12000;
const ZOOM_TOLERANCE = 1.2;
const LANDMARK_MIN_ZOOM = 14.3;

function ensure3DBuildingsLayer(map) {
  if (!map || map.getLayer("mambo-3d-buildings")) return;

  const style = map.getStyle();
  if (!style || !style.sources) return;

  if (style.sources.composite) {
    const labelLayer = (style.layers || []).find(
      (l) => l.type === "symbol" && l.layout && l.layout["text-field"]
    );
    try {
      map.addLayer(
        {
          id: "mambo-3d-buildings",
          source: "composite",
          "source-layer": "building",
          filter: ["==", "extrude", "true"],
          type: "fill-extrusion",
          minzoom: 14,
          paint: {
            "fill-extrusion-color": "#e2e8f0",
            "fill-extrusion-height": [
              "interpolate",
              ["linear"],
              ["zoom"],
              14,
              0,
              14.5,
              ["coalesce", ["get", "height"], 10],
            ],
            "fill-extrusion-base": [
              "interpolate",
              ["linear"],
              ["zoom"],
              14,
              0,
              14.5,
              ["coalesce", ["get", "min_height"], 0],
            ],
            "fill-extrusion-opacity": 0.82,
          },
        },
        labelLayer?.id
      );
    } catch (_) {
      /* ignore */
    }
  }
}

const MARKER_STYLE_ID = "map3d-marker-styles";

function ensureMarkerStyles() {
  if (typeof document === "undefined" || document.getElementById(MARKER_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = MARKER_STYLE_ID;
  style.textContent = `
    @keyframes m3dPulse {
      0%   { transform: translate(-50%, -50%) scale(0.8); opacity: 0.9; }
      100% { transform: translate(-50%, -50%) scale(2.4); opacity: 0; }
    }
    .mapboxgl-marker {
      will-change: transform;
    }
    .m3d-client {
      width: 22px; height: 22px; position: relative;
      display: flex; align-items: center; justify-content: center;
      pointer-events: none;
    }
    .m3d-client-pulse {
      position: absolute; left: 50%; top: 50%; width: 38px; height: 38px;
      transform: translate(-50%, -50%); border-radius: 50%;
      background: rgba(37, 99, 235, 0.28);
      animation: m3dPulse 1.8s ease-out infinite;
    }
    .m3d-client-dot {
      position: relative; width: 14px; height: 14px;
      border-radius: 50%; background: #2563eb;
      border: 3px solid #ffffff;
      box-shadow: 0 3px 10px rgba(37, 99, 235, 0.55);
      box-sizing: border-box;
    }
    .m3d-dest {
      position: relative; width: 30px; height: 40px;
      display: flex; flex-direction: column; align-items: center;
      pointer-events: none;
      z-index: 15;
    }
    .m3d-dest-pin {
      width: 26px; height: 26px; border-radius: 50%;
      background: linear-gradient(145deg, #ff6a2b 0%, #e11d48 100%);
      border: 2.5px solid #ffffff;
      box-shadow: 0 4px 12px rgba(225, 29, 72, 0.45);
      display: flex; align-items: center; justify-content: center;
      box-sizing: border-box;
    }
    .m3d-dest-tip {
      width: 0; height: 0; margin-top: -1px;
      border-left: 6px solid transparent;
      border-right: 6px solid transparent;
      border-top: 10px solid #e11d48;
    }
    .m3d-pickup .m3d-dest-pin {
      background: linear-gradient(145deg, #6366f1 0%, #4338ca 100%);
      box-shadow: 0 4px 12px rgba(67, 56, 202, 0.45);
    }
    .m3d-pickup .m3d-dest-tip { border-top-color: #4338ca; }
    .m3d-dest-label {
      position: absolute; bottom: 44px; left: 50%;
      transform: translateX(-50%);
      background: rgba(15, 23, 42, 0.94); color: #ffffff;
      font: 700 10px/1.2 system-ui, -apple-system, sans-serif;
      padding: 3px 8px; border-radius: 6px; white-space: nowrap;
      max-width: 150px; overflow: hidden; text-overflow: ellipsis;
      box-shadow: 0 3px 10px rgba(0, 0, 0, 0.3);
      pointer-events: none;
    }
    .m3d-driver {
      width: 46px; height: 46px;
      display: flex; align-items: center; justify-content: center;
      background: rgba(255, 255, 255, 0.94);
      border: 2px solid #0f172a;
      border-radius: 50%;
      box-shadow: 0 4px 12px rgba(15, 23, 42, 0.25);
      box-sizing: border-box;
    }
    .m3d-driver img {
      width: 30px; height: 30px; object-fit: contain; display: block;
      pointer-events: none;
    }
    .m3d-landmark {
      position: relative; display: flex; flex-direction: column;
      align-items: center; gap: 2px; user-select: none;
      transition: opacity 0.2s ease, transform 0.2s ease;
    }
    .m3d-landmark--hidden {
      opacity: 0;
      pointer-events: none !important;
      transform: scale(0.85);
    }
    .m3d-landmark--selected .m3d-landmark-badge {
      transform: scale(1.18);
      box-shadow: 0 0 0 3px rgba(249, 115, 22, 0.35), 0 4px 12px rgba(15, 23, 42, 0.3);
    }
    .m3d-landmark-badge {
      width: 26px; height: 26px; border-radius: 50%; background: #ffffff;
      border: 2px solid #6366f1; box-shadow: 0 2px 7px rgba(15, 23, 42, 0.22);
      display: flex; align-items: center; justify-content: center;
      font-size: 12px; line-height: 1; box-sizing: border-box;
    }
    .m3d-landmark-label {
      background: rgba(15, 23, 42, 0.88); color: #ffffff;
      font: 600 9px/1.15 system-ui, -apple-system, sans-serif;
      padding: 2px 6px; border-radius: 5px; white-space: nowrap;
      max-width: 105px; overflow: hidden; text-overflow: ellipsis;
      box-shadow: 0 2px 5px rgba(0, 0, 0, 0.2); pointer-events: none;
    }
  `;
  document.head.appendChild(style);
}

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

function extractLandmarkCoords(lm) {
  if (!lm) return null;
  const lat = Number(lm.lat ?? lm.latitude ?? lm.location?.lat);
  const lng = Number(lm.lon ?? lm.lng ?? lm.longitude ?? lm.location?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return [lat, lng];
}

function normalizeBearing(deg) {
  const n = Number(deg);
  if (!Number.isFinite(n)) return 0;
  return ((n % 360) + 360) % 360;
}

function buildLandmarkElement(lm, onClick = null) {
  const el = document.createElement("div");
  el.className = "m3d-landmark";

  if (onClick) {
    el.style.pointerEvents = "auto";
    el.style.cursor = "pointer";
    el.onclick = (e) => {
      e.stopPropagation();
      onClick(lm);
    };
  }

  const badge = document.createElement("div");
  badge.className = "m3d-landmark-badge";
  if (lm.color) badge.style.borderColor = lm.color;
  badge.textContent = lm.icon || "📍";
  el.appendChild(badge);

  if (lm.name) {
    const label = document.createElement("div");
    label.className = "m3d-landmark-label";
    label.textContent = lm.name;
    el.appendChild(label);
  }

  return el;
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
  const facing = normalizeBearing(getDriverIconFacing(imgSrc));
  const angle = normalizeBearing(rotation) - facing;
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
  img.style.transform = `rotate(${angle}deg)`;
  el.appendChild(img);
  return el;
}

function syncLabel(marker, text) {
  const el = marker?.getElement();
  if (!el) return;
  let label = el.querySelector(".m3d-dest-label");
  if (text && String(text).trim()) {
    if (!label) {
      label = document.createElement("div");
      label.className = "m3d-dest-label";
      el.appendChild(label);
    }
    label.textContent = String(text).trim();
  } else if (label) {
    label.remove();
  }
}

export default function MapLibreInner({
  userPos,
  destPos,
  pickupPos = null,
  pickupLabel = "",
  destLabel = "",
  route,
  drivers = [],
  landmarks = [],
  showLandmarks = false,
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
  onLandmarkClick = null,
  onFatalMapError = null,
  routeColor = "#10b981",
  pitch = PITCH,
  mapStyleUrl = MAP_STYLES.streets,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const clientMarkerRef = useRef(null);
  const destMarkerRef = useRef(null);
  const pickupMarkerRef = useRef(null);
  const driverMarkersRef = useRef(new Map());
  const landmarkMarkersRef = useRef(new Map());
  const fallbackLockedRef = useRef(FORCE_OSM_FALLBACK);
  const baseStyleLoadedRef = useRef(false);
  const styleReadyRef = useRef(false);
  const fatalErrorFiredRef = useRef(false);
  const onFatalMapErrorRef = useRef(onFatalMapError);
  onFatalMapErrorRef.current = onFatalMapError;
  const bottomInsetRef = useRef(bottomInset);
  bottomInsetRef.current = bottomInset;

  const effectivePitch = Math.max(Number(pitch) || PITCH, PITCH);

  const [map, setMap] = useState(null);
  const [styleReady, setStyleReady] = useState(false);
  const [mapError, setMapError] = useState("");
  const [resizeTick, setResizeTick] = useState(0);
  const [currentZoom, setCurrentZoom] = useState(15.2);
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

  const resolvedDestBadge = destBadge || destLabel || (hasDest ? "Arrivée" : "");
  const resolvedPickupBadge = pickupBadge || (hasPickup ? pickupLabel || "Récupération" : "");

  const userLngLatRef = useRef(null);
  const destLngLatRef = useRef(null);
  const pickLngLatRef = useRef(null);
  userLngLatRef.current = hasUser ? [userLng, userLat] : null;
  destLngLatRef.current = hasDest ? [destLng, destLat] : null;
  pickLngLatRef.current = hasPickup ? [pickLng, pickLat] : null;

  const syncMarkersAgainstPanelHeight = useCallback(() => {
    const m = mapRef.current;
    if (!isAlive(m)) return;

    const containerH = m.getContainer()?.clientHeight || 0;
    const insetBottom = Math.max(0, Number(bottomInsetRef.current) || 0);
    if (!containerH || insetBottom <= 0) return;

    const limitBottom = containerH - insetBottom;

    const hideableMarkers = [
      clientMarkerRef.current,
      ...Array.from(driverMarkersRef.current.values()),
      ...Array.from(landmarkMarkersRef.current.values()),
    ];

    hideableMarkers.forEach((marker) => {
      if (!marker) return;
      const el = marker.getElement();
      const lngLat = marker.getLngLat();
      if (!el || !lngLat) return;
      const pt = m.project([lngLat.lng, lngLat.lat]);
      const isCoveredByPanel = pt.y > limitBottom;
      el.style.display = isCoveredByPanel ? "none" : "";
    });

    [destMarkerRef.current, pickupMarkerRef.current].forEach((marker) => {
      if (marker?.getElement()) {
        marker.getElement().style.display = "";
      }
    });
  }, []);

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

    baseStyleLoadedRef.current = false;
    styleReadyRef.current = false;
    fatalErrorFiredRef.current = false;
    setMapError("");

    const useOsmDirectly =
      FORCE_OSM_FALLBACK || fallbackLockedRef.current || !MAPBOX_TOKEN;

    mapboxgl.accessToken = useOsmDirectly
      ? (MAPBOX_TOKEN || FALLBACK_ACCESS_TOKEN)
      : MAPBOX_TOKEN;

    const startStyle = useOsmDirectly
      ? OSM_RASTER_FALLBACK_STYLE
      : mapStyleUrl || MAP_STYLES.streets;

    const instance = new mapboxgl.Map({
      container: containerRef.current,
      style: startStyle,
      center: initialCenterRef.current,
      zoom: 15.2,
      pitch: effectivePitch,
      maxPitch: 50,
      bearing: 0,
      antialias: true,
      attributionControl: false,
      collectResourceTiming: false,
      transformRequest: (url) => {
        if (
          url.includes("events.mapbox.com") ||
          (useOsmDirectly && url.includes("api.mapbox.com"))
        ) {
          return { url: "data:," };
        }
        return { url };
      },
    });

    instance.addControl(new mapboxgl.NavigationControl({ visualizePitch: true }), "top-right");
    instance.addControl(new mapboxgl.AttributionControl({ compact: true }), "bottom-left");

    const advanceFallback = () => {
      if (!isAlive(instance) || fallbackLockedRef.current) return;
      fallbackLockedRef.current = true;
      baseStyleLoadedRef.current = false;
      instance.setStyle(OSM_RASTER_FALLBACK_STYLE);
    };

    const onLoad = () => {
      baseStyleLoadedRef.current = true;
      styleReadyRef.current = true;
      setMapError("");
      ensure3DBuildingsLayer(instance);
      instance.setPitch(effectivePitch);
      setCurrentZoom(instance.getZoom());
      setStyleReady(true);
      requestAnimationFrame(() => {
        if (isAlive(instance)) instance.resize();
      });
      syncMarkersAgainstPanelHeight();
    };

    const onStyleLoad = () => {
      styleReadyRef.current = true;
      ensure3DBuildingsLayer(instance);
      instance.setPitch(effectivePitch);
      setStyleReady(true);
      requestAnimationFrame(() => {
        if (isAlive(instance)) instance.resize();
      });
      syncMarkersAgainstPanelHeight();
    };

    const onZoomEnd = () => {
      if (isAlive(instance)) setCurrentZoom(instance.getZoom());
      syncMarkersAgainstPanelHeight();
    };

    const onMoveOrResize = () => {
      syncMarkersAgainstPanelHeight();
    };

    const onError = (e) => {
      const err = e?.error;
      const status = err?.status;
      const url = String(err?.url || "");
      const msg = String(err?.message || "");
      console.warn("[Map3D] erreur carte :", status || "", url || msg || "unknown");

      if (/valid mapbox access token/i.test(msg)) {
        mapboxgl.accessToken = FALLBACK_ACCESS_TOKEN;
        if (!fatalErrorFiredRef.current && typeof onFatalMapErrorRef.current === "function") {
          fatalErrorFiredRef.current = true;
          onFatalMapErrorRef.current(msg);
        }
      }

      if (!baseStyleLoadedRef.current && !fallbackLockedRef.current) {
        const isStyleFailure =
          status === 401 ||
          status === 403 ||
          url.includes("/styles/") ||
          url.includes("api.mapbox.com") ||
          /style|token|unauthorized|forbidden/i.test(msg);
        if (isStyleFailure) {
          advanceFallback();
          return;
        }
      }

      if (!styleReadyRef.current) {
        setMapError(msg || "Tuiles indisponibles (réseau/VPN)");
      }
    };

    const canvas = instance.getCanvas();
    const onContextLost = (ev) => {
      ev.preventDefault();
      setMapError("Contexte WebGL interrompu");
      console.warn("[Map3D] contexte WebGL perdu : tentative de récupération");
      if (!fatalErrorFiredRef.current && typeof onFatalMapErrorRef.current === "function") {
        fatalErrorFiredRef.current = true;
        onFatalMapErrorRef.current("webglcontextlost");
      }
    };
    const onContextRestored = () => {
      if (!isAlive(instance)) return;
      setMapError("");
      instance.resize();
      instance.triggerRepaint();
    };
    canvas.addEventListener("webglcontextlost", onContextLost, false);
    canvas.addEventListener("webglcontextrestored", onContextRestored, false);

    instance.on("load", onLoad);
    instance.on("style.load", onStyleLoad);
    instance.on("zoomend", onZoomEnd);
    instance.on("move", onMoveOrResize);
    instance.on("rotate", onMoveOrResize);
    instance.on("pitch", onMoveOrResize);
    instance.on("resize", onMoveOrResize);
    instance.on("error", onError);

    mapRef.current = instance;
    setMap(instance);

    const resizeTimer = setTimeout(() => {
      if (isAlive(instance)) instance.resize();
    }, 250);

    return () => {
      clearTimeout(resizeTimer);
      instance.off("load", onLoad);
      instance.off("style.load", onStyleLoad);
      instance.off("zoomend", onZoomEnd);
      instance.off("move", onMoveOrResize);
      instance.off("rotate", onMoveOrResize);
      instance.off("pitch", onMoveOrResize);
      instance.off("resize", onMoveOrResize);
      instance.off("error", onError);
      canvas.removeEventListener("webglcontextlost", onContextLost, false);
      canvas.removeEventListener("webglcontextrestored", onContextRestored, false);
      removedMaps.add(instance);
      instance.remove();
      mapRef.current = null;
      setMap(null);
      styleReadyRef.current = false;
      setStyleReady(false);
    };
  }, [effectivePitch, mapStyleUrl, syncMarkersAgainstPanelHeight]);

  useEffect(() => {
    if (!isAlive(map)) return;
    map.easeTo({ pitch: effectivePitch, duration: 400 });
  }, [map, effectivePitch]);

  useEffect(() => {
    syncMarkersAgainstPanelHeight();
  }, [bottomInset, resizeTick, syncMarkersAgainstPanelHeight]);

  useEffect(() => {
    if (!isAlive(map) || !hasUser) return undefined;
    const marker = new mapboxgl.Marker({
      element: buildClientElement(),
      anchor: "center",
      pitchAlignment: "viewport",
      rotationAlignment: "viewport",
    })
      .setLngLat(userLngLatRef.current)
      .addTo(map);
    clientMarkerRef.current = marker;
    syncMarkersAgainstPanelHeight();
    return () => {
      marker.remove();
      clientMarkerRef.current = null;
    };
  }, [map, hasUser, syncMarkersAgainstPanelHeight]);

  useEffect(() => {
    if (clientMarkerRef.current && hasUser) {
      clientMarkerRef.current.setLngLat([userLng, userLat]);
      syncMarkersAgainstPanelHeight();
    }
  }, [map, hasUser, userLat, userLng, syncMarkersAgainstPanelHeight]);

  useEffect(() => {
    if (!isAlive(map) || !hasDest) return undefined;
    const marker = new mapboxgl.Marker({
      element: buildDestElement(),
      anchor: "bottom",
      pitchAlignment: "viewport",
      rotationAlignment: "viewport",
    })
      .setLngLat(destLngLatRef.current)
      .addTo(map);
    destMarkerRef.current = marker;
    syncLabel(marker, resolvedDestBadge);
    syncMarkersAgainstPanelHeight();
    return () => {
      marker.remove();
      destMarkerRef.current = null;
    };
  }, [map, hasDest, resolvedDestBadge, syncMarkersAgainstPanelHeight]);

  useEffect(() => {
    if (destMarkerRef.current && hasDest) {
      destMarkerRef.current.setLngLat([destLng, destLat]);
      syncMarkersAgainstPanelHeight();
    }
  }, [map, hasDest, destLat, destLng, syncMarkersAgainstPanelHeight]);

  useEffect(() => {
    syncLabel(destMarkerRef.current, resolvedDestBadge);
  }, [map, hasDest, resolvedDestBadge]);

  useEffect(() => {
    if (!isAlive(map) || !hasPickup) return undefined;
    const marker = new mapboxgl.Marker({
      element: buildPickupElement(),
      anchor: "bottom",
      pitchAlignment: "viewport",
      rotationAlignment: "viewport",
    })
      .setLngLat(pickLngLatRef.current)
      .addTo(map);
    pickupMarkerRef.current = marker;
    syncLabel(marker, resolvedPickupBadge);
    syncMarkersAgainstPanelHeight();
    return () => {
      marker.remove();
      pickupMarkerRef.current = null;
    };
  }, [map, hasPickup, resolvedPickupBadge, syncMarkersAgainstPanelHeight]);

  useEffect(() => {
    if (pickupMarkerRef.current && hasPickup) {
      pickupMarkerRef.current.setLngLat([pickLng, pickLat]);
      syncMarkersAgainstPanelHeight();
    }
  }, [map, hasPickup, pickLat, pickLng, syncMarkersAgainstPanelHeight]);

  useEffect(() => {
    syncLabel(pickupMarkerRef.current, resolvedPickupBadge);
  }, [map, hasPickup, resolvedPickupBadge]);

  useEffect(() => {
    if (!isAlive(map)) return;
    const store = driverMarkersRef.current;
    const seen = new Set();

    (drivers || []).forEach((d, index) => {
      const coords = extractCoords(d);
      if (!coords) return;
      const iconSrc = d.iconUrl || getDriverMarkerIcon(d.typeVehicule || d.vehicleType, d.modeVtc);
      const key = String(d.id ?? `drv-${index}`);
      seen.add(key);

      const angle = normalizeBearing(d.rotation) - normalizeBearing(getDriverIconFacing(iconSrc));
      const existing = store.get(key);

      if (existing) {
        existing.setLngLat([coords[1], coords[0]]);
        const img = existing.getElement()?.querySelector("img");
        if (img) {
          if (img.src !== iconSrc) img.src = iconSrc;
          if (Number.isFinite(d.rotation)) {
            img.style.transform = `rotate(${angle}deg)`;
          }
        }
      } else {
        const marker = new mapboxgl.Marker({
          element: buildDriverElement(
            iconSrc,
            Number.isFinite(d.rotation) ? d.rotation : 0,
            onDriverClick ? () => onDriverClick(d) : null
          ),
          anchor: "center",
          pitchAlignment: "viewport",
          rotationAlignment: "viewport",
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

    syncMarkersAgainstPanelHeight();
  }, [map, drivers, onDriverClick, syncMarkersAgainstPanelHeight]);

  useEffect(() => {
    const store = driverMarkersRef.current;
    return () => {
      store.forEach((marker) => marker.remove());
      store.clear();
    };
  }, [map]);

  useEffect(() => {
    if (!isAlive(map)) return;
    const store = landmarkMarkersRef.current;
    const seen = new Set();
    const showAllLandmarks = Boolean(showLandmarks) && currentZoom >= LANDMARK_MIN_ZOOM;

    (landmarks || []).forEach((lm, index) => {
      const coords = extractLandmarkCoords(lm);
      if (!coords) return;
      const key = String(lm.id ?? `${lm.name || "lm"}-${index}`);
      seen.add(key);

      const isSelectedPlace =
        Boolean(showLandmarks) &&
        ((hasDest &&
          Math.abs(coords[0] - destLat) < 0.00015 &&
          Math.abs(coords[1] - destLng) < 0.00015) ||
          (hasPickup &&
            Math.abs(coords[0] - pickLat) < 0.00015 &&
            Math.abs(coords[1] - pickLng) < 0.00015));

      const shouldShow = showAllLandmarks || isSelectedPlace;
      const existing = store.get(key);

      if (existing) {
        existing.setLngLat([coords[1], coords[0]]);
        const inner = existing.getElement()?.querySelector(".m3d-landmark");
        if (inner) {
          inner.classList.toggle("m3d-landmark--hidden", !shouldShow);
          inner.classList.toggle("m3d-landmark--selected", isSelectedPlace);
        }
      } else {
        const innerEl = buildLandmarkElement(lm, onLandmarkClick);
        innerEl.classList.toggle("m3d-landmark--hidden", !shouldShow);
        innerEl.classList.toggle("m3d-landmark--selected", isSelectedPlace);

        const marker = new mapboxgl.Marker({
          element: innerEl,
          anchor: "bottom",
          pitchAlignment: "viewport",
          rotationAlignment: "viewport",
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

    syncMarkersAgainstPanelHeight();
  }, [
    map,
    landmarks,
    showLandmarks,
    currentZoom,
    hasDest,
    destLat,
    destLng,
    hasPickup,
    pickLat,
    pickLng,
    onLandmarkClick,
    syncMarkersAgainstPanelHeight,
  ]);

  useEffect(() => {
    const store = landmarkMarkersRef.current;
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
      if (first) {
        first = false;
        return;
      }
      setResizeTick((t) => t + 1);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!isAlive(map) || !onUserMove) return undefined;
    const handler = (e) => {
      if (e && e.originalEvent) onUserMove();
    };
    const events = ["dragstart", "zoomstart", "rotatestart", "pitchstart"];
    events.forEach((n) => map.on(n, handler));
    return () => events.forEach((n) => map.off(n, handler));
  }, [map, onUserMove]);

  useEffect(() => {
    if (!isAlive(map)) return;
    const el = map.getContainer().querySelector(".mapboxgl-ctrl-top-right");
    if (el) el.style.marginTop = `${controlsTopOffset}px`;
  }, [map, controlsTopOffset]);

  useEffect(() => {
    if (!isAlive(map) || !Array.isArray(recenterRequest)) return;
    const [lat, lng] = recenterRequest;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    map.flyTo({ center: [lng, lat], zoom: 15.5, pitch: effectivePitch, duration: 800 });
  }, [map, recenterRequest, effectivePitch]);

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

    const struct = `${hasUser}|${hasPickup}|${hasDest}|${fitToDrivers ? (drivers || []).length : 0}|${effectivePitch}`;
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
        zoom: isFirst || recenterForced || z < 14 ? 15.2 : z,
        pitch: effectivePitch,
        bearing: 0,
        offset: [0, (top - bottom) / 2],
        duration,
      });
      return undefined;
    }

    const bounds = pts.reduce((b, p) => b.extend(p), new mapboxgl.LngLatBounds(pts[0], pts[0]));
    const cam = map.cameraForBounds(bounds, { padding, maxZoom: 16.5 });
    lastFitRef.current = { struct, insetsKey, tick: recenterTick };

    if (!forced && allVisible && cam && Math.abs(cam.zoom - map.getZoom()) < ZOOM_TOLERANCE) {
      return undefined;
    }

    map.fitBounds(bounds, { padding, maxZoom: 16.5, duration, pitch: effectivePitch, bearing: 0 });
    return undefined;
  }, [
    map,
    fitKey,
    topInset,
    bottomInset,
    followEnabled,
    fitPaused,
    recenterTick,
    effectivePitch,
    resizeTick,
    fitToDrivers,
    hasUser,
    hasPickup,
    hasDest,
    drivers,
  ]);

  return (
    <div style={{ width: "100%", height: "100%", position: "absolute", inset: 0 }}>
      <div
        ref={containerRef}
        style={{ width: "100%", height: "100%", position: "absolute", inset: 0 }}
      />
      {mapError && !styleReady ? (
        <div
          style={{
            position: "absolute",
            top: `${controlsTopOffset}px`,
            left: "16px",
            zIndex: 20,
            background: "rgba(15, 23, 42, 0.88)",
            color: "#ffffff",
            fontSize: "12px",
            padding: "6px 10px",
            borderRadius: "8px",
            pointerEvents: "none",
          }}
        >
          Carte : {mapError}
        </div>
      ) : null}
    </div>
  );
}