// src/components/Map3D/Map3D.jsx
import { lazy, Suspense } from "react";
import "./Map3D.css";

const MapLibreInner = lazy(() => import("./MapLibreInner"));

export default function Map3D(props) {
  return (
    <div className="map-3d-wrapper">
      <Suspense
        fallback={
          <div className="map-3d-loading">
            <div className="map-3d-spinner" />
            <span>Chargement de la vue 3D…</span>
          </div>
        }
      >
        <MapLibreInner {...props} />
      </Suspense>
    </div>
  );
}