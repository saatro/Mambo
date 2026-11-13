// src/components/UltimateDrivingView.helpers.js
// Helpers géographiques + moteur vocal + utilitaires pour UltimateDrivingView.js
import { useEffect, useCallback, useRef } from "react";

// ====================== HELPERS GÉO ======================
export function getDistance(lat1, lon1, lat2, lon2) {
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
export function bearingDeg(a, b) {
  if (!a || !b) return 0;
  const rad = Math.PI / 180;
  const dLon = (b[1] - a[1]) * rad;
  const y = Math.sin(dLon) * Math.cos(b[0] * rad);
  const x =
    Math.cos(a[0] * rad) * Math.sin(b[0] * rad) -
    Math.sin(a[0] * rad) * Math.cos(b[0] * rad) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function findClosestSegment(vehiclePos, route) {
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

export function remainingDistanceAlongRoute(vehiclePos, route, fromIndex) {
  if (!route || route.length < 2 || !vehiclePos) return 0;
  let total = 0;
  const start = Math.max(0, fromIndex || 0);
  if (route[start + 1]) {
    total += getDistance(
      vehiclePos[0],
      vehiclePos[1],
      route[start + 1][0],
      route[start + 1][1]
    );
  }
  for (let i = start + 1; i < route.length - 1; i++) {
    total += getDistance(route[i][0], route[i][1], route[i + 1][0], route[i + 1][1]);
  }
  return total;
}

// Partie de la route qu'il reste à parcourir
export function trimRoute(vehiclePos, route) {
  if (!Array.isArray(route) || route.length < 2) return [];
  const c = vehiclePos ? findClosestSegment(vehiclePos, route) : null;
  if (!c) return route;
  const rest = route.slice(c.index + 1);
  const head = c.distance < 50 ? [c.point] : [vehiclePos, c.point];
  return [...head, ...rest];
}

// Point situé `meters` mètres plus loin le long d'une polyligne [[lat,lng]...]
export function pointAlong(path, meters) {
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

// Caméra : cale sur le véhicule et oriente la carte dans le sens de la route
export function getCameraTarget(vehiclePos, route, nextRoute, lookAheadM = 40) {
  const cur = trimRoute(vehiclePos, route);
  const nxt = Array.isArray(nextRoute) && nextRoute.length >= 2 ? nextRoute : [];
  const path =
    cur.length >= 2 ? (nxt.length ? [...cur, ...nxt.slice(1)] : cur) : trimRoute(vehiclePos, nxt);
  if (path.length < 2) return { point: vehiclePos, bearing: null };

  const origin = path[0];
  const ahead = pointAlong(path, lookAheadM);
  const gap = getDistance(origin[0], origin[1], ahead[0], ahead[1]);
  return { point: origin, bearing: gap < 3 ? null : bearingDeg(origin, ahead) };
}

// Épingle MapLibre (drapeau de livraison / colis pour ramassage)
export function buildPin(kind) {
  const el = document.createElement("div");
  el.className = `udv-dest-pin${kind === "stop" ? " udv-dest-pin--stop" : ""}`;
  const icon =
    kind === "stop"
      ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"/><path d="M3 8l9 5 9-5M12 13v8"/></svg>`
      : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M5 21V3" stroke="white" stroke-width="3" stroke-linecap="round"/><path d="M5 4h12l-3 4 3 4H5" fill="white"/></svg>`;
  el.innerHTML = `<div class="udv-dest-pin-head">${icon}</div><div class="udv-dest-pin-tip"></div>`;
  return el;
}

export function toSafePos(pos) {
  if (!Array.isArray(pos) || pos.length < 2) return null;
  const lat = Number(pos[0]);
  const lng = Number(pos[1]);
  return Number.isFinite(lat) && Number.isFinite(lng) ? [lat, lng] : null;
}

// Suivi des cartes détruites
export const removedMaps = new WeakSet();
export const isAlive = (m) => !!m && !removedMaps.has(m);

// Signature d'une route (pour ne réagir qu'aux vrais changements)
export function sigOf(r) {
  return Array.isArray(r) && r.length >= 2
    ? `${r.length}|${r[0][0]}|${r[0][1]}|${r[r.length - 1][0]}|${r[r.length - 1][1]}`
    : "";
}

// ====================== MOTEUR VOCAL ======================
export function useNavVoice(enabled) {
  const lastSpokenRef = useRef("");
  const lastTimeRef = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined" || !window.speechSynthesis) return undefined;
    window.speechSynthesis.getVoices();
    const noop = () => {};
    window.speechSynthesis.onvoiceschanged = noop;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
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
          voices.find(
            (v) => v.lang.startsWith("fr") && /Google|Thomas|Amelie|Marie/i.test(v.name)
          ) || voices.find((v) => v.lang.startsWith("fr"));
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

export function formatDistanceVoice(meters) {
  if (meters >= 1000) {
    const km = (meters / 1000).toFixed(1).replace(".0", "");
    return `${km} kilomètre${km === "1" ? "" : "s"}`;
  }
  const m = Math.round(meters / 10) * 10;
  return `${m} mètres`;
}