import { useEffect, useRef, useState } from "react";
import type { Viewer } from "cesium";
import { createViewer } from "../cesium/createViewer";
import { captureCamera } from "../cesium/captureCamera";

export const RENDER_RECOVERY_EVENT = "cardeal:render-recovery";

// Terrain is set by useProjectTerrain (survey terrain or Cesium World Terrain).
export function useCesiumViewer(cameraCapture = false) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    let instance: Viewer;
    try {
      instance = createViewer(containerRef.current);
      setViewer(instance);
    } catch (cause) {
      console.error("Cesium initialization failed", cause);
      setError("Não foi possível iniciar o mapa 3D. Ative WebGL e aceleração de hardware e recarregue.");
      return;
    }

    function logCamera() {
      if (!instance.isDestroyed()) console.log(JSON.stringify(captureCamera(instance), null, 2));
    }
    if (import.meta.env.DEV && cameraCapture) window.addEventListener("cardeal:capture-camera", logCamera);

    // Cesium stops its render loop on any frame error. Listeners (measurements) drop what they
    // were drawing, then the loop restarts. Give up only after repeated errors in a short span.
    let recentErrors: number[] = [];
    let restartTimer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = instance.scene.renderError.addEventListener((_scene, cause) => {
      console.error("Cesium render error", cause);
      const now = performance.now();
      recentErrors = [...recentErrors.filter((time) => now - time < 30000), now];
      window.dispatchEvent(new CustomEvent(RENDER_RECOVERY_EVENT));
      if (recentErrors.length > 3) {
        setError("Ocorreu um erro ao renderizar o mapa. Recarregue para reiniciar.");
        return;
      }
      clearTimeout(restartTimer);
      restartTimer = setTimeout(() => {
        if (instance.isDestroyed()) return;
        instance.useDefaultRenderLoop = true;
        instance.scene.requestRender();
      }, 50);
    });
    return () => {
      if (import.meta.env.DEV && cameraCapture) window.removeEventListener("cardeal:capture-camera", logCamera);
      clearTimeout(restartTimer);
      unsubscribe();
      if (!instance.isDestroyed()) instance.destroy();
    };
  }, [cameraCapture]);

  return { containerRef, viewer, error };
}
