import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  X,
  Package,
  Scale,
  Ruler,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  SlidersHorizontal,
} from "lucide-react";
import colisRuralImg from "../assets/colis_rural_dimensions.png";
import saloniChargeImg from "../assets/saloni_tricycle_charge.png";
import vtcChargeImg from "../assets/vtc.png";

import antaraFretImg from "../assets/antara_fret_rural.png";
import camionDimensionsImg from "../assets/camion_dimensions.png";
import bicycletteDimensionsImg from "../assets/bicyclette_dimensions.png";
import pietonDimensionsImg from "../assets/pieton_dimensions.png";
import "./ParametresLivraisonModal.css";

const VEHICLE_SPECS = {
  MotoNoStress: {
    label: "Moto NoStress / 24h (Abidjan)",
    maxWeightKg: 35,
    maxWidthCm: 40,
    maxLengthCm: 40,
    maxHeightCm: 40,
    packagingExample: "Carton 40 × 40 cm max · 35 kg max",
    instructions:
      "Le colis doit tenir dans un carton de 40 × 40 cm maximum et ne pas dépasser 35 kg afin de préserver la stabilité du livreur à moto sur Abidjan.",
    recommendedVehicle: "VtcEco",
    recommendedLabel: "Cargo mini",
    guideImg: colisRuralImg,
  },
  Moto: {
    label: "Moto Standard / 3h (Abidjan)",
    maxWeightKg: 35,
    maxWidthCm: 40,
    maxLengthCm: 40,
    maxHeightCm: 40,
    packagingExample: "Carton 40 × 40 cm max · 35 kg max",
    instructions:
      "Limite moto Abidjan : 35 kg max et dimensions ≤ 40 × 40 cm. Au-delà, privilégiez un véhicule Cargo.",
    recommendedVehicle: "VtcEco",
    recommendedLabel: "Cargo mini",
    guideImg: colisRuralImg,
  },
  MotoChap: {
    label: "Moto Chap / 15 min (Abidjan)",
    maxWeightKg: 15,
    maxWidthCm: 40,
    maxLengthCm: 40,
    maxHeightCm: 35,
    packagingExample: "Carton 40 × 40 cm max · 15 kg max (Express)",
    instructions:
      "Livraison express rapide : limitez le poids à 15 kg et le format à 40 × 40 cm max pour circuler facilement dans le trafic d'Abidjan.",
    recommendedVehicle: "Moto",
    recommendedLabel: "Moto Standard (30 kg)",
    guideImg: colisRuralImg,
  },
  VtcEco: {
    label: "Cargo mini",
    maxWeightKg: 120,
    maxWidthCm: 80,
    maxLengthCm: 100,
    maxHeightCm: 80,
    packagingExample: "Cartons & sacs ≤ 100 × 80 × 80 cm · 120 kg max",
    instructions:
      "Si votre marchandise dépasse 120 kg ou 100 × 80 × 80 cm, sélectionnez le mode Cargo standard ou Camion.",
    recommendedVehicle: "VtcConfort",
    recommendedLabel: "Cargo",
    guideImg: vtcChargeImg,
  },
  VtcConfort: {
    label: "Cargo",
    maxWeightKg: 350,
    maxWidthCm: 140,
    maxLengthCm: 180,
    maxHeightCm: 130,
    packagingExample: "Grand colis / palette ≤ 180 × 140 cm · 350 kg max",
    instructions:
      "Au-delà de 350 kg ou des dimensions de chargement cargo, passez sur Camion pour un transport sécurisé.",
    recommendedVehicle: "VtcSuv",
    recommendedLabel: "Camion",
    guideImg: camionDimensionsImg,
  },
  VtcSuv: {
    label: "Camion",
    maxWeightKg: 1500,
    maxWidthCm: 220,
    maxLengthCm: 350,
    maxHeightCm: 200,
    packagingExample: "Fret / gros volume · 350 × 220 × 200 cm · 1 500 kg max",
    instructions:
      "Le poids ou les dimensions dépassent la capacité standard du camion. Contactez l'assistance Mambo pour un affrètement dédié.",
    recommendedVehicle: null,
    recommendedLabel: null,
    guideImg: camionDimensionsImg,
  },
  TaxiEco: {
    label: "Piéton (Abidjan)",
    maxWeightKg: 5,
    maxWidthCm: 30,
    maxLengthCm: 35,
    maxHeightCm: 25,
    packagingExample: "Petit sac / enveloppe ≤ 35 × 30 × 25 cm · 5 kg max",
    instructions:
      "En mode Piéton, le colis doit rester léger (≤ 5 kg) et compact (≤ 35 × 30 cm) sur un rayon de 2 km max.",
    recommendedVehicle: "Moto",
    recommendedLabel: "Moto Standard",
    guideImg: pietonDimensionsImg,
  },
  TaxiConfort: {
    label: "Bicyclette (Abidjan)",
    maxWeightKg: 15,
    maxWidthCm: 40,
    maxLengthCm: 45,
    maxHeightCm: 35,
    packagingExample: "Sacoche / carton ≤ 45 × 40 × 35 cm · 15 kg max",
    instructions:
      "À bicyclette, le chargement est limité à 15 kg et 45 × 40 cm max pour garder l'équilibre.",
    recommendedVehicle: "Moto",
    recommendedLabel: "Moto Standard",
    guideImg: bicycletteDimensionsImg,
  },
  TaxiArrangement: {
    label: "Négociable",
    maxWeightKg: 80,
    maxWidthCm: 70,
    maxLengthCm: 80,
    maxHeightCm: 60,
    packagingExample: "Colis modulable selon accord · 80 kg max",
    instructions:
      "Précisez le poids et les dimensions exactes du colis afin d'en informer le livreur lors de la négociation.",
    recommendedVehicle: "VtcEco",
    recommendedLabel: "Cargo mini",
    guideImg: antaraFretImg,
  },
  moto: {
    label: "Moto Rurale",
    maxWeightKg: 35,
    maxWidthCm: 45,
    maxLengthCm: 50,
    maxHeightCm: 40,
    packagingExample: "Carton / sac ≤ 50 × 45 × 40 cm · 35 kg max",
    instructions:
      "En zone rurale, la moto accepte jusqu'à 35 kg et 50 × 45 × 40 cm. Au-delà, choisissez Saloni, VTC Rural ou Antara.",
    recommendedVehicle: "saloni",
    recommendedLabel: "Saloni (Tricycle)",
    guideImg: colisRuralImg,
  },
  saloni: {
    label: "Saloni (Tricycle)",
    maxWeightKg: 50,
    maxWidthCm: 70,
    maxLengthCm: 70,
    maxHeightCm: 50,
    packagingExample: "Personnes et bagages en course ",
    instructions:
      "Le tricycle Saloni supporte jusqu'à 50 kg. Pour un volume supérieur, optez pour Antara.",
    recommendedVehicle: "antara",
    recommendedLabel: "Antara",
    guideImg: saloniChargeImg,
  },
  antara: {
    label: "Antara",
    maxWeightKg: 1000,
    maxWidthCm: 100,
    maxLengthCm: 150,
    maxHeightCm: 100,
    packagingExample: "Chargement lourd / agricole · 150 × 100 × 160 cm · 1 000 kg max",
    instructions:
      "Le chargement dépasse 1 000 kg ou les dimensions maximales de l'Antara. Réduisez la charge ou fractionnez l'envoi.",
    recommendedVehicle: null,
    recommendedLabel: null,
    guideImg: antaraFretImg,
  },
  vtc: {
    label: "Voiture",
    maxWeightKg: 100,
    maxWidthCm: 70,
    maxLengthCm: 100,
    maxHeightCm: 60,
    packagingExample: "Course Colis uniquement ou Personnes + bagages dans le coffre.",
    instructions:
      "Pour des charges supérieures à 100 kg en zone rurale, préférez un Antara.",
    recommendedVehicle: "vtc",
    recommendedLabel: "VTC Rural",
    guideImg: vtcChargeImg,
  },
  RuralPieton: {
    label: "Coursier (Zone Rurale)",
    maxWeightKg: 5,
    maxWidthCm: 30,
    maxLengthCm: 35,
    maxHeightCm: 25,
    packagingExample: "Petit colis ≤ 35 × 30 × 25 cm · 5 kg max",
    instructions:
      "En mode Piéton rural (≤ 5 km), le poids doit rester ≤ 5 kg et les dimensions ≤ 35 × 30 cm.",
    recommendedVehicle: "moto",
    recommendedLabel: "Moto Rurale",
    guideImg: pietonDimensionsImg,
  },
  RuralBicyclette: {
    label: "Bicyclette (Zone Rurale)",
    maxWeightKg: 15,
    maxWidthCm: 40,
    maxLengthCm: 45,
    maxHeightCm: 35,
    packagingExample: "Carton / sac ≤ 45 × 40 × 35 cm · 15 kg max",
    instructions:
      "À bicyclette en zone rurale (≤ 5 km), limitez le poids à 15 kg et 45 × 40 cm max.",
    recommendedVehicle: "moto",
    recommendedLabel: "Moto Rurale",
    guideImg: bicycletteDimensionsImg,
  },
};

export default function ParametresLivraisonModal({
  isOpen,
  onClose,
  vehicleKey,
  vehicleConfig,
  deliveryParams,
  onSaveParams,
  onSelectVehicle,
}) {
  const spec = useMemo(() => {
    return (
      VEHICLE_SPECS[vehicleKey] || {
        label: vehicleConfig?.mode || "Véhicule",
        maxWeightKg: 30,
        maxWidthCm: 40,
        maxLengthCm: 40,
        maxHeightCm: 40,
        packagingExample: "Carton 40 × 40 cm max · 30 kg max",
        instructions:
          "Vérifiez que le poids et les dimensions de votre colis respectent la capacité du véhicule.",
        recommendedVehicle: null,
        recommendedLabel: null,
        guideImg: colisRuralImg,
      }
    );
  }, [vehicleKey, vehicleConfig]);

  const [weightKg, setWeightKg] = useState(
    deliveryParams?.weightKg ?? Math.min(5, spec.maxWeightKg)
  );
  const [lengthCm, setLengthCm] = useState(
    deliveryParams?.lengthCm ?? Math.min(35, spec.maxLengthCm)
  );
  const [widthCm, setWidthCm] = useState(
    deliveryParams?.widthCm ?? Math.min(35, spec.maxWidthCm)
  );
  const [heightCm, setHeightCm] = useState(
    deliveryParams?.heightCm ?? Math.min(30, spec.maxHeightCm)
  );
  const [notes, setNotes] = useState(deliveryParams?.notes ?? "");

  // Gestion du Swipe Down pour fermer le modal
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startYRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setWeightKg(deliveryParams?.weightKg ?? Math.min(5, spec.maxWeightKg));
      setLengthCm(deliveryParams?.lengthCm ?? Math.min(35, spec.maxLengthCm));
      setWidthCm(deliveryParams?.widthCm ?? Math.min(35, spec.maxWidthCm));
      setHeightCm(deliveryParams?.heightCm ?? Math.min(30, spec.maxHeightCm));
      setNotes(deliveryParams?.notes ?? "");
      setDragOffsetY(0);
      setIsDragging(false);
    }
  }, [isOpen, vehicleKey, deliveryParams, spec]);

  const numWeight = Number(weightKg) || 0;
  const numLength = Number(lengthCm) || 0;
  const numWidth = Number(widthCm) || 0;
  const numHeight = Number(heightCm) || 0;

  const isWeightExceeded = numWeight > spec.maxWeightKg;
  const isDimensionsExceeded =
    numLength > spec.maxLengthCm ||
    numWidth > spec.maxWidthCm ||
    numHeight > spec.maxHeightCm;
  const hasExceeded = isWeightExceeded || isDimensionsExceeded;

  const handleTouchStart = (e) => {
    if (e.touches && e.touches.length > 0) {
      startYRef.current = e.touches[0].clientY;
      setIsDragging(true);
    }
  };

  const handleTouchMove = (e) => {
    if (!isDragging || startYRef.current === null) return;
    const currentY = e.touches[0].clientY;
    const deltaY = Math.max(0, currentY - startYRef.current);
    setDragOffsetY(deltaY);
  };

  const handleTouchEnd = () => {
    setIsDragging(false);
    if (dragOffsetY > 95) {
      setDragOffsetY(0);
      onClose();
    } else {
      setDragOffsetY(0);
    }
    startYRef.current = null;
  };

  const handleSave = (e) => {
    e.preventDefault();
    onSaveParams({
      weightKg: numWeight,
      lengthCm: numLength,
      widthCm: numWidth,
      heightCm: numHeight,
      maxWeightKg: spec.maxWeightKg,
      maxDimensionsCm: `${spec.maxLengthCm} × ${spec.maxWidthCm} × ${spec.maxHeightCm}`,
      isWithinLimits: !hasExceeded,
      notes: notes.trim(),
    });
    onClose();
  };

  if (!isOpen) return null;

  const activeIllustration = spec.guideImg || vehicleConfig?.img;

  return (
    <div
      className="plm-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`plm-sheet ${isDragging ? "dragging" : ""}`}
        style={{
          transform: `translateY(${dragOffsetY}px)`,
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {/* Poignée Swipe Down */}
        <div className="plm-swipe-zone" onClick={onClose} title="Glisser vers le bas pour fermer">
          <div className="plm-swipe-handle" />
          <span className="plm-swipe-hint">Glisser vers le bas pour fermer</span>
        </div>

        {/* En-tête */}
        <div className="plm-header">
          <div className="plm-header-left">
            <div className="plm-badge-icon">
              <SlidersHorizontal size={18} />
            </div>
            <div>
              <h3 className="plm-title">Paramètres de la livraison</h3>
              <p className="plm-subtitle">{spec.label}</p>
            </div>
          </div>
          <button
            type="button"
            className="plm-close-btn"
            onClick={onClose}
            aria-label="Fermer les paramètres de livraison"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSave} className="plm-body">
          {/* Illustration élargie & Limites du véhicule */}
          <div
            className="plm-illustration-card"
            style={{
              flexDirection: "column",
              alignItems: "stretch",
              gap: "12px",
            }}
          >
            <div
              className="plm-img-box"
              style={{
                width: "100%",
                height: "205px",
                borderRadius: "16px",
                overflow: "hidden",
                background: "#f8fafc",
              }}
            >
              {activeIllustration ? (
                <img
                  src={activeIllustration}
                  alt={spec.label}
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "contain",
                    borderRadius: "12px",
                  }}
                />
              ) : (
                <Package size={36} />
              )}
            </div>
            <div className="plm-spec-summary">
              <span className="plm-spec-pill">
                <Package size={13} /> {spec.packagingExample}
              </span>
              <p className="plm-spec-text">
                Dimensions max : <strong>{spec.maxLengthCm} × {spec.maxWidthCm} × {spec.maxHeightCm} cm</strong> · Poids max : <strong>{spec.maxWeightKg} kg</strong>
              </p>
            </div>
          </div>

          {/* Champs éditables : Poids & Dimensions */}
          <div className="plm-section">
            <label className="plm-field-label">
              <Scale size={15} /> Poids estimé du colis (kg)
            </label>
            <div className="plm-input-wrap">
              <input
                type="number"
                min="0"
                step="0.5"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                className={`plm-input ${isWeightExceeded ? "exceeded" : ""}`}
                placeholder="Ex: 15"
              />
              <span className="plm-unit">kg (max {spec.maxWeightKg} kg)</span>
            </div>
          </div>

          <div className="plm-section">
            <label className="plm-field-label">
              <Ruler size={15} /> Dimensions du colis / carton (cm)
            </label>
            <div className="plm-dims-grid">
              <div className="plm-dim-box">
                <span>Longueur</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={lengthCm}
                  onChange={(e) => setLengthCm(e.target.value)}
                  className={`plm-input ${numLength > spec.maxLengthCm ? "exceeded" : ""}`}
                />
                <small>Max {spec.maxLengthCm} cm</small>
              </div>
              <div className="plm-dim-box">
                <span>Largeur</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={widthCm}
                  onChange={(e) => setWidthCm(e.target.value)}
                  className={`plm-input ${numWidth > spec.maxWidthCm ? "exceeded" : ""}`}
                />
                <small>Max {spec.maxWidthCm} cm</small>
              </div>
              <div className="plm-dim-box">
                <span>Hauteur</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  className={`plm-input ${numHeight > spec.maxHeightCm ? "exceeded" : ""}`}
                />
                <small>Max {spec.maxHeightCm} cm</small>
              </div>
            </div>
          </div>

          {/* Alerte & instructions si poids ou dimension supérieur */}
          {hasExceeded ? (
            <div className="plm-alert-box">
              <div className="plm-alert-header">
                <AlertTriangle size={18} />
                <span>
                  {isWeightExceeded && isDimensionsExceeded
                    ? "Poids et dimensions supérieurs aux limites"
                    : isWeightExceeded
                    ? "Poids supérieur à la limite autorisée"
                    : "Dimensions supérieures à la limite autorisée"}
                </span>
              </div>
              <p className="plm-alert-text">{spec.instructions}</p>
              {spec.recommendedVehicle && onSelectVehicle && (
                <button
                  type="button"
                  className="plm-switch-vehicle-btn"
                  onClick={() => {
                    onSelectVehicle(spec.recommendedVehicle);
                  }}
                >
                  <span>Passer à {spec.recommendedLabel}</span>
                  <ArrowRight size={15} />
                </button>
              )}
            </div>
          ) : (
            <div className="plm-ok-box">
              <CheckCircle2 size={16} />
              <span>Colis compatible avec {spec.label} ({spec.packagingExample}).</span>
            </div>
          )}

          {/* Note optionnelle pour le livreur */}
          <div className="plm-section">
            <label className="plm-field-label">Précision d&apos;emballage (optionnel)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="plm-input"
              placeholder="Ex: Carton fragile bien scotché, sac fermé..."
            />
          </div>

          <button type="submit" className="plm-submit-btn">
            Valider les paramètres de livraison
          </button>
        </form>
      </div>
    </div>
  );
}