// src/hooks/useDriverCargoEligibility.js
import { useMemo } from "react";
import { getCargoTypeById, canDriverAcceptMission } from "../utils/cargoTypes";

// Retourne les infos cargo du livreur + un prédicat d'éligibilité
export default function useDriverCargoEligibility(userData) {
  const cargoTypeId = userData?.cargoType || null; // ex: "cargo_standard"
  const cargo = getCargoTypeById(cargoTypeId);

  const isCargoDriver = !!cargo;

  const canAccept = useMemo(
    () => (mission) => canDriverAcceptMission(cargoTypeId, mission),
    [cargoTypeId]
  );

  return {
    cargoTypeId,
    cargo,
    isCargoDriver,
    canAccept,
    // pour filtrer les offres Firestore côté client
    cargoFilter: cargo
      ? {
          cargoType: cargoTypeId,
          maxVolumeM3: cargo.maxVolumeM3,
          accepts: cargo.accepts,
        }
      : null,
  };
}