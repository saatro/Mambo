// src/hooks/useCourseRoute.js
// Itinéraire COMPLET d'une course, tenu à jour pendant tout le parcours :
//   phase ramassage : [ livreur → ramassage ] (tronçon "live") + [ ramassage → livraison ] (tronçon "suivant")
//   phase livraison : [ livreur → livraison ] (tronçon "live")
//
// Pourquoi ce hook : l'ancien calcul repartait de zéro à chaque point GPS (jusqu'à 3 appels OSRM à la suite,
// annulés dès le point suivant) -> le résultat n'arrivait presque jamais. Ici :
//   - le tronçon fixe (ramassage → livraison) n'est calculé qu'UNE fois par course ;
//   - le tronçon "live" n'est recalculé que si le livreur a bougé de plus de MOVE_REFRESH_M
//     (et au plus toutes les MIN_REFRESH_MS) ou si la cible change ;
//   - une requête en cours n'est jamais annulée par un simple nouveau point GPS.
import { useEffect, useMemo, useRef, useState } from "react";

const OSRM_URL = "https://router.project-osrm.org/route/v1/driving";
const MOVE_REFRESH_M = 40;
const MIN_REFRESH_MS = 8000;

const PICKUP_STATUSES = ["pending", "offering", "accepted", "arrived_at_pickup", "ready_for_pickup"];
const DELIVERY_STATUSES = ["in_transit", "arrived_at_client"];

function distM(a, b) {
  const R = 6371000;
  const rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad;
  const dLon = (b[1] - a[1]) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function toPos(loc) {
  if (!loc || loc.lat == null || loc.lng == null) return null;
  const lat = Number(loc.lat);
  const lng = Number(loc.lng);
  return Number.isFinite(lat) && Number.isFinite(lng) ? [lat, lng] : null;
}

// Un tronçon : { positions: [[lat,lng]...], distance (km)|null, duration (min)|null }
async function fetchLeg(start, end, signal) {
  try {
    const url = `${OSRM_URL}/${start[1]},${start[0]};${end[1]},${end[0]}?overview=full&geometries=geojson`;
    const res = await fetch(url, { signal });
    const data = await res.json();
    const r = data?.routes?.[0];
    if (r) {
      return {
        positions: r.geometry.coordinates.map((c) => [c[1], c[0]]),
        distance: r.distance / 1000,
        duration: r.duration / 60,
      };
    }
  } catch (e) {
    if (e?.name === "AbortError") throw e;
  }
  // Repli : ligne droite (la route reste visible même si OSRM est indisponible)
  return { positions: [start, end], distance: null, duration: null };
}

export default function useCourseRoute(mission, myPos) {
  const status = mission?.status;
  const pickupLat = mission?.pickupLocation?.lat;
  const pickupLng = mission?.pickupLocation?.lng;
  const dropLat = mission?.dropoffLocation?.lat;
  const dropLng = mission?.dropoffLocation?.lng;
  const missionDistance = Number(mission?.distance || 0);
  const missionDuration = Number(mission?.duration || 0);

  // Positions primitives : les effets ne réagissent plus à chaque nouvel objet `mission` de Firestore
  const pickup = useMemo(() => toPos({ lat: pickupLat, lng: pickupLng }), [pickupLat, pickupLng]);
  const dropoff = useMemo(() => toPos({ lat: dropLat, lng: dropLng }), [dropLat, dropLng]);

  const pickupPhase = !!pickup && PICKUP_STATUSES.includes(status);
  const deliveryPhase = !!dropoff && DELIVERY_STATUSES.includes(status);
  const target = pickupPhase ? pickup : deliveryPhase || dropoff ? dropoff : null;
  const targetKey = target ? `${target[0].toFixed(6)},${target[1].toFixed(6)}` : "";
  const hasMission = !!status;

  const [staticLeg, setStaticLeg] = useState(null); // { key, leg }
  const [liveLeg, setLiveLeg] = useState(null); // { key, leg }
  const lastLiveRef = useRef(null); // { origin, time, key }
  const abortRef = useRef(null);

  // ---- Tronçon fixe : ramassage → livraison (une seule fois par course) ----
  const staticKey = pickup && dropoff ? `${pickup.join(",")}>${dropoff.join(",")}` : "";
  useEffect(() => {
    if (!staticKey) {
      setStaticLeg(null);
      return undefined;
    }
    const ac = new AbortController();
    fetchLeg(pickup, dropoff, ac.signal)
      .then((leg) => setStaticLeg({ key: staticKey, leg }))
      .catch(() => {});
    return () => ac.abort();
    // pickup / dropoff sont déduits de staticKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staticKey]);

  // ---- Tronçon "live" : livreur → cible, rafraîchi seulement quand c'est utile ----
  useEffect(() => {
    if (!hasMission || !target || !myPos) {
      setLiveLeg(null);
      lastLiveRef.current = null;
      return;
    }
    const last = lastLiveRef.current;
    const moved = last ? distM(last.origin, myPos) : Infinity;
    const age = last ? Date.now() - last.time : Infinity;
    const stale = !last || last.key !== targetKey || (moved > MOVE_REFRESH_M && age > MIN_REFRESH_MS);
    if (!stale) return;

    lastLiveRef.current = { origin: myPos, time: Date.now(), key: targetKey };
    if (abortRef.current) abortRef.current.abort(); // seulement quand une NOUVELLE requête remplace l'ancienne
    const ac = new AbortController();
    abortRef.current = ac;
    fetchLeg(myPos, target, ac.signal)
      .then((leg) => setLiveLeg({ key: targetKey, leg }))
      .catch(() => {});
    // `target` est déduit de targetKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMission, targetKey, myPos]);

  useEffect(() => () => abortRef.current?.abort(), []);

  return useMemo(() => {
    if (!hasMission) {
      return { segments: [], liveRoute: [], nextRoute: [], distanceKm: 0, durationMin: 0, pickupPhase: false };
    }

    // Le tronçon "live" n'est utilisé que s'il correspond à la cible actuelle (sinon ligne droite provisoire)
    const live =
      liveLeg && liveLeg.key === targetKey
        ? liveLeg.leg
        : target && myPos
        ? { positions: [myPos, target], distance: null, duration: null }
        : null;
    const stat = staticLeg && staticLeg.key === staticKey ? staticLeg.leg : null;

    const liveRoute = live?.positions || [];
    const nextRoute = pickupPhase ? stat?.positions || [] : [];

    let totalKm = (live?.distance || 0) + (pickupPhase ? stat?.distance || 0 : 0);
    let totalMin = (live?.duration || 0) + (pickupPhase ? stat?.duration || 0 : 0);
    if (!pickupPhase && !deliveryPhase && stat) {
      // statuts hors parcours (ex. terminée) : on garde le tracé ramassage → livraison
      totalKm = stat.distance || 0;
      totalMin = stat.duration || 0;
    }

    // Format historique (utilisé par la carte et l'orientation du véhicule)
    const segments = [];
    if (liveRoute.length) {
      segments.push(
        pickupPhase
          ? { positions: liveRoute, color: "#6366f1", dashArray: "10, 10" }
          : { positions: liveRoute, color: "#10b981", dashArray: null }
      );
    }
    if (nextRoute.length) segments.push({ positions: nextRoute, color: "#10b981", dashArray: null });
    if (!segments.length && stat) segments.push({ positions: stat.positions, color: "#10b981", dashArray: null });

    return {
      segments,
      liveRoute,
      nextRoute,
      distanceKm: totalKm > 0 ? Number(totalKm.toFixed(1)) : missionDistance,
      durationMin: totalMin > 0 ? Math.ceil(totalMin) : missionDuration,
      pickupPhase,
    };
  }, [hasMission, liveLeg, staticLeg, staticKey, targetKey, target, myPos, pickupPhase, deliveryPhase, missionDistance, missionDuration]);
}