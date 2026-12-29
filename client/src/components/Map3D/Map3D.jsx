import { lazy, Suspense, useCallback, useState } from "react";
import MapLeaflet from "../MapLeaflet";

const MapLibreInner = lazy(() => import("./MapLibreInner"));

export default function Map3D({ pitch = 20, force2D = false, ...props }) {
  const [useLeafletFallback, setUseLeafletFallback] = useState(Boolean(force2D));

  const handleFatalMapError = useCallback(() => {
    setUseLeafletFallback(true);
  }, []);

  if (force2D || useLeafletFallback) {
    return <MapLeaflet {...props} />;
  }

  return (
    <Suspense fallback={null}>
      <MapLibreInner
        pitch={pitch}
        onFatalMapError={handleFatalMapError}
        {...props}
      />
    </Suspense>
  );
}