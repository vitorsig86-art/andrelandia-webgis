import { useEffect, useState } from "react";
import { CesiumTerrainProvider, EllipsoidTerrainProvider, IonResource, Terrain, type Viewer } from "cesium";
import type { ProjectTerrainConfig, TerrainSource } from "../projects/types";

export type TerrainStatus = "loading" | "ready" | "fallback";

function surveyToken(config: ProjectTerrainConfig) {
  const name = config.survey.tokenEnv;
  const value = name ? (import.meta.env as Record<string, string | undefined>)[name]?.trim() : undefined;
  return value || undefined;
}

// The scene terrain is real geometry: picking, clamping, sampleTerrainMostDetailed and
// the measurement tools all read the active provider. Switching sources replaces it.
export function useProjectTerrain(viewer: Viewer | null, config: ProjectTerrainConfig | undefined, source: TerrainSource) {
  const [status, setStatus] = useState<TerrainStatus>("loading");
  const [activeSource, setActiveSource] = useState<TerrainSource | "ellipsoid">("ellipsoid");

  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;
    const scene = viewer.scene;
    const wanted: TerrainSource = config ? source : "world";
    let active = true;
    let fellBack = false;
    let terrain: Terrain | undefined;
    let removeReady = () => {};
    let removeError = () => {};
    let removeTileError = () => {};
    setStatus("loading");

    function useEllipsoid() {
      if (!active || fellBack || viewer!.isDestroyed()) return;
      fellBack = true;
      scene.terrainProvider = new EllipsoidTerrainProvider();
      scene.requestRender();
      setStatus("fallback");
      setActiveSource("ellipsoid");
      // Terrain errors may contain authenticated URLs. Never log the raw error.
      console.warn(`${wanted === "survey" ? "Survey terrain" : "Cesium World Terrain"} unavailable; using WGS84 Ellipsoid.`);
    }

    try {
      if (wanted === "survey" && config) {
        const token = surveyToken(config);
        const provider = token
          ? IonResource.fromAssetId(config.survey.assetId, { accessToken: token }).then((resource) => CesiumTerrainProvider.fromUrl(resource))
          : CesiumTerrainProvider.fromIonAssetId(config.survey.assetId);
        terrain = new Terrain(provider);
      } else {
        // createViewer has already assigned VITE_CESIUM_ION_TOKEN.
        terrain = Terrain.fromWorldTerrain();
      }
      removeError = terrain.errorEvent.addEventListener((cause: unknown) => {
        // Status code only: the raw error may carry the access token in its URL.
        const status = (cause as { statusCode?: number } | undefined)?.statusCode;
        console.warn(`${wanted === "survey" ? `Survey terrain (ion ${config?.survey.assetId})` : "Cesium World Terrain"} could not be created${status ? ` (HTTP ${status})` : ""}.`);
        useEllipsoid();
        if (!active) removeError();
      });
      scene.setTerrain(terrain);
      removeReady = terrain.readyEvent.addEventListener((provider) => {
        if (!active || fellBack || viewer.isDestroyed()) return;
        // A failed tile must not discard the whole terrain: Cesium keeps the parent tile there.
        // Only a provider that cannot be created falls back to the ellipsoid.
        let warned = false;
        removeTileError = provider.errorEvent.addEventListener((tileError) => {
          tileError.retry = false;
          if (!warned) {
            warned = true;
            console.warn(`${wanted === "survey" ? "Survey terrain" : "Cesium World Terrain"}: tile ${tileError.level}/${tileError.x}/${tileError.y} unavailable; keeping the parent tile.`);
          }
        });
        setStatus("ready");
        setActiveSource(wanted);
        scene.requestRender();
      });
    } catch {
      useEllipsoid();
    }

    return () => {
      active = false;
      removeReady();
      removeTileError();
      // Keep a safe error listener while initialization is pending: Terrain's
      // default handler otherwise prints the original credential-bearing error.
      if (terrain?.ready || fellBack) removeError();
    };
  }, [viewer, config, source]);

  return { status, activeSource };
}
