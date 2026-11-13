// src/utils/cargoTypes.js
// Source de vérité UNIQUE pour la logique Cargo.
// Chaque cargo a une capacité volumétrique + une catégorie de mission.
// Une course Cargo ne peut être acceptée QUE par un livreur dont la capacité
// couvre le volume requis ET dont la catégorie correspond.

export const CARGO_TYPES = {
  // ── Cargo mini : petits colis volumineux, jusqu'à 1 m³
  cargo_mini: {
    id: "cargo_mini",
    label: "Cargo Mini",
    shortLabel: "Cargo mini",
    maxVolumeM3: 1,
    maxWeightKg: 50,
    category: "cargo_light",
    icon: "car-eco",
    base: 2500,
    km: 500,
    description: "Colis volumineux jusqu'à 1 m³ (50 kg max)",
    // missionTypes acceptés (voir MISSION_VOLUME)
    accepts: ["colis_volumineux", "colis_standard"],
  },

  // ── Cargo standard : jusqu'à 2 m³
  cargo_standard: {
    id: "cargo_standard",
    label: "Cargo Standard",
    shortLabel: "Cargo std",
    maxVolumeM3: 2,
    maxWeightKg: 150,
    category: "cargo_medium",
    icon: "car-confort",
    base: 3500,
    km: 500,
    description: "Marchandises jusqu'à 2 m³ (150 kg max)",
    accepts: ["colis_volumineux", "colis_standard", "electromenager"],
  },

  // ── Camion : grands déménagements et autres
  camion: {
    id: "camion",
    label: "Camion",
    shortLabel: "Camion",
    maxVolumeM3: 20, // 20 m³ (camion de déménagement standard)
    maxWeightKg: 1500,
    category: "cargo_heavy",
    icon: "car-suv",
    base: 4500,
    km: 600,
    description: "Déménagements et gros volumes (jusqu'à 20 m³)",
    accepts: ["demenagement", "colis_volumineux", "electromenager", "materiaux"],
  },
};

// Helper de récupération sécurisé
export function getCargoTypeById(id) {
  if (!id) return null;
  return CARGO_TYPES[id] || null;
}

// Volume typique par type de mission (m³)
// Utilisé pour calculer le cargo minimal requis.
export const MISSION_VOLUME = {
  colis_standard: { minM3: 0, maxM3: 0.5, label: "Colis standard" },
  colis_volumineux: { minM3: 0.5, maxM3: 2, label: "Colis volumineux" },
  electromenager: { minM3: 1, maxM3: 2, label: "Électroménager" },
  demenagement: { minM3: 2, maxM3: 20, label: "Déménagement" },
  materiaux: { minM3: 2, maxM3: 20, label: "Matériaux" },
};

// Retourne la liste des cargo types compatibles avec une mission
export function getCompatibleCargoTypes(missionType, volumeM3 = null) {
  const vol = volumeM3 ?? MISSION_VOLUME[missionType]?.maxM3 ?? 0;
  return Object.values(CARGO_TYPES).filter(
    (c) => c.accepts.includes(missionType) && c.maxVolumeM3 >= vol
  );
}

// Vérifie qu'un livreur (avec sa capacité déclarée) peut prendre une mission
export function canDriverAcceptMission(driverCargo, mission) {
  if (!driverCargo || !mission) return false;
  const cargo = getCargoTypeById(driverCargo);
  if (!cargo) return false;

  const missionType = mission.cargoMissionType || mission.missionType || "colis_standard";
  const volume = Number(mission.volumeM3 ?? MISSION_VOLUME[missionType]?.maxM3 ?? 0);
  const weight = Number(mission.weightKg ?? 0);

  // La mission doit être dans les catégories acceptées
  if (!cargo.accepts.includes(missionType)) return false;
  // Capacité volumétrique suffisante
  if (volume > cargo.maxVolumeM3) return false;
  // Capacité poids suffisante (si renseigné)
  if (weight > 0 && weight > cargo.maxWeightKg) return false;

  return true;
}

// Cargo minimal recommandé pour une mission (pour l'UI côté client)
export function getMinimumCargoForMission(missionType, volumeM3 = null) {
  const compatible = getCompatibleCargoTypes(missionType, volumeM3);
  if (!compatible.length) return null;
  return compatible.reduce((min, c) =>
    c.maxVolumeM3 < min.maxVolumeM3 ? c : min
  );
}