// src/components/CargoTypeSelector.jsx
import React from "react";
import { Truck, Package, Home } from "lucide-react";
import { CARGO_TYPES } from "../utils/cargoTypes";
import "./CargoTypeSelector.css";

const ICONS = {
  cargo_mini: Package,
  cargo_standard: Truck,
  camion: Home,
};

export default function CargoTypeSelector({ value, onChange, disabled = false }) {
  return (
    <div className="cargo-selector">
      <p className="cargo-selector-title">Quel est votre type de Cargo ?</p>
      <p className="cargo-selector-sub">
        Vous ne recevrez que les courses compatibles avec votre capacité.
      </p>
      <div className="cargo-selector-grid">
        {Object.values(CARGO_TYPES).map((c) => {
          const Icon = ICONS[c.id] || Truck;
          const selected = value === c.id;
          return (
            <button
              key={c.id}
              type="button"
              disabled={disabled}
              onClick={() => onChange?.(c.id)}
              className={`cargo-card${selected ? " is-selected" : ""}`}
            >
              <div className="cargo-card-icon">
                <Icon size={22} />
              </div>
              <div className="cargo-card-body">
                <span className="cargo-card-label">{c.label}</span>
                <span className="cargo-card-capacity">
                  ≤ {c.maxVolumeM3} m³ · {c.maxWeightKg} kg
                </span>
                <span className="cargo-card-desc">{c.description}</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}