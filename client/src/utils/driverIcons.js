// src/utils/driverIcons.js
import livreurMarkerImg from "../assets/marker-livreur.png";
import suvMarkerImg from "../assets/marker-suv.png";
import taxiMarkerImg from "../assets/marker-taxi.png";
import vtcEcoMarkerImg from "../assets/marker-vct-eco.png";
import vtcConfortMarkerImg from "../assets/marker-vct-confort.png";
import camionMarkerImg from "../assets/camion.png";
import antaraMarkerImg from "../assets/marker-antara.png";
import bicycletteMarkerImg from "../assets/marker-bicyclette.png";

const norm = (v) =>
  String(v || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

export function getDriverMarkerIcon(type, mode = "") {
  const cleanType = norm(type);
  const cleanMode = norm(mode);
  const blob = `${cleanType} ${cleanMode}`;

  // 🛡️ VÉRIFICATIONS PRIORITAIRES
  if (blob.includes("antara")) {
    return antaraMarkerImg;
  }
  if (blob.includes("bicyclette") || blob.includes("bicycle") || blob.includes("velo")) {
    return bicycletteMarkerImg;
  }
  if (blob.includes("camion") || blob.includes("suv")) {
    return camionMarkerImg;
  }

  switch (cleanType) {
    case "suv":
      return suvMarkerImg;
    case "taxi":
    case "hustle":
    case "pieton":
    case "piéton":
      return taxiMarkerImg;
    case "bicyclette":
      return bicycletteMarkerImg;
    case "eco":
      return vtcEcoMarkerImg;
    case "camion":
      return camionMarkerImg;
    case "cargo":
    case "vtc":
    case "confort":
      return vtcConfortMarkerImg;
    case "moto":
      return livreurMarkerImg;
    default: {
      if (cleanMode.includes("antara")) return antaraMarkerImg;
      if (cleanMode.includes("bicyclette") || cleanMode.includes("bicycle")) return bicycletteMarkerImg;
      if (cleanMode.includes("suv") || cleanMode.includes("camion")) return camionMarkerImg;
      if (cleanMode.includes("eco") || cleanMode.includes("mini")) return vtcEcoMarkerImg;
      if (cleanMode.includes("cargo") || cleanMode.includes("confort")) return vtcConfortMarkerImg;
      if (cleanMode.includes("pieton") || cleanMode.includes("piéton") || cleanMode.includes("taxi")) return taxiMarkerImg;
      return livreurMarkerImg;
    }
  }
}

const ICON_FACING = new Map([
  [vtcConfortMarkerImg, 0],
  [camionMarkerImg, 0],
  [antaraMarkerImg, 0],
  [suvMarkerImg, 0],
  [bicycletteMarkerImg, 0],
  [taxiMarkerImg, 0] // 👈 Ajouté pour que le piéton / taxi regarde dans le bon axe de rotation
]);

export const getDriverIconFacing = (src) => ICON_FACING.get(src) ?? 90;