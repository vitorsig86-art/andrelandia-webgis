import { useEffect, useRef, useState } from "react";
import { Cesium3DTileset, GeoJsonDataSource, ImageryLayer, type Viewer } from "cesium";
import { applyProjectCamera } from "../cesium/projectCamera";
import { assertImageryLayerReady, attachLayer, createBasemapFallback, isBasemapFallback, loadLayer, removeLayer, setVectorOpacity, setVectorVisibility, type LoadedLayer } from "../cesium/loadLayer";
import { createImageryTileErrorHandler } from "../cesium/imageryTileErrors";
import { createModelTerrainCutout } from "../cesium/modelTerrainCutout";
import { isRasterSource, type LayerStatus, type ProjectConfig } from "../projects/types";

export function useProjectLayers(viewer: Viewer | null, project: ProjectConfig, visible: Set<string>) {
  const loaded = useRef(new Map<string, LoadedLayer>());
  const opacityRef = useRef(new Map<string, number>());
  const [rasterOpacities, setRasterOpacities] = useState<Record<string, number>>({});
  const visibleRef = useRef(visible);
  const loadVisibleLayersRef = useRef<(() => void) | null>(null);
  const loadVisibleTilesRef = useRef<(() => void) | null>(null);
  const terrainCutouts = useRef(new Map<string, ReturnType<typeof createModelTerrainCutout>>());
  // Copies of rasters draped over 3D Tiles: key `${rasterId}|${tilesetId}`.
  const drapes = useRef(new Map<string, { tileset: Cesium3DTileset; layer: ImageryLayer }>());

  // Keeps one draped copy of each drapeOnModels raster on each loaded model,
  // mirroring the raster's visibility, opacity and project order.
  function syncDrapes(): void {
    if (!viewer || viewer.isDestroyed()) return;
    const resources = loaded.current;
    const tilesets = project.layers
      .map((definition) => ({ id: definition.id, layer: resources.get(definition.id) }))
      .filter((entry): entry is { id: string; layer: Cesium3DTileset } => entry.layer instanceof Cesium3DTileset && !entry.layer.isDestroyed());
    const drapeable = project.layers.filter((definition) => definition.drapeOnModels);
    const wanted = new Set<string>();
    for (const tileset of tilesets) {
      let index = 0;
      for (const definition of drapeable) {
        const source = resources.get(definition.id);
        if (!(source instanceof ImageryLayer) || source.isDestroyed()) continue;
        const key = `${definition.id}|${tileset.id}`;
        wanted.add(key);
        let drape = drapes.current.get(key);
        if (drape && drape.layer.isDestroyed()) { drapes.current.delete(key); drape = undefined; }
        if (!drape) {
          const layer = new ImageryLayer(source.imageryProvider, { rectangle: source.rectangle, show: false });
          tileset.layer.imageryLayers.add(layer, Math.min(index, tileset.layer.imageryLayers.length));
          drape = { tileset: tileset.layer, layer };
          drapes.current.set(key, drape);
        }
        drape.layer.alpha = source.alpha;
        drape.layer.show = visibleRef.current.has(definition.id);
        index++;
      }
    }
    for (const [key, drape] of drapes.current) {
      if (wanted.has(key)) continue;
      if (!drape.tileset.isDestroyed() && drape.tileset.imageryLayers.contains(drape.layer)) drape.tileset.imageryLayers.remove(drape.layer, true);
      else if (!drape.layer.isDestroyed()) drape.layer.destroy();
      drapes.current.delete(key);
    }
  }
  const syncDrapesRef = useRef(syncDrapes);
  syncDrapesRef.current = syncDrapes;
  visibleRef.current = visible;
  const [statuses, setStatuses] = useState<Record<string, LayerStatus>>({});
  const [mapWarning, setMapWarning] = useState<string | null>(null);

  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;
    let cancelled = false;
    const resources = new Map<string, LoadedLayer>();
    loaded.current = resources;
    const unsubscribe: (() => void)[] = [];
    setMapWarning(null);
    setStatuses(Object.fromEntries(project.layers.map((layer) => [layer.id, layer.source.format === "3d-tiles" || layer.lazy ? "idle" : "loading"])));
    applyProjectCamera(viewer, project);

    const pendingTiles = new Set<string>();
    const failedTiles = new Set<string>();
    const loadVisibleTiles = () => {
      if (cancelled || viewer.isDestroyed()) return;
      for (const definition of project.layers) {
        if (definition.source.format !== "3d-tiles") continue;
        if (!visibleRef.current.has(definition.id)) {
          failedTiles.delete(definition.id);
          continue;
        }
        if (resources.has(definition.id) || pendingTiles.has(definition.id) || failedTiles.has(definition.id)) continue;
        pendingTiles.add(definition.id);
        setStatuses((current) => ({ ...current, [definition.id]: "loading" }));
        void (async () => {
          try {
            const layer = await loadLayer(definition);
            if (!(layer instanceof Cesium3DTileset)) throw new Error("Expected a 3D Tiles layer.");
            if (cancelled || viewer.isDestroyed()) {
              if (!layer.isDestroyed()) layer.destroy();
              return;
            }
            resources.set(definition.id, layer);
            layer.show = visibleRef.current.has(definition.id);
            let reportedTileFailure = false;
            unsubscribe.push(layer.tileFailed.addEventListener(() => {
              if (cancelled || reportedTileFailure) return;
              reportedTileFailure = true;
              console.warn(`Tile loading failed for ${definition.name}; further tile errors are suppressed.`);
            }));
            await attachLayer(viewer, layer);
            if (cancelled || viewer.isDestroyed()) {
              removeLayer(viewer, layer);
              return;
            }
            if (definition.source.format === "3d-tiles" && definition.source.terrainCutout && definition.source.clipping && definition.source.clipping.enabled !== false) {
              const cutout = createModelTerrainCutout(viewer, definition.source.clipping);
              terrainCutouts.current.set(definition.id, cutout);
              cutout.setVisible(layer.show);
            }
            setStatuses((current) => ({ ...current, [definition.id]: "ready" }));
            syncDrapesRef.current();
            viewer.scene.requestRender();
          } catch {
            if (cancelled || viewer.isDestroyed()) return;
            const failedLayer = resources.get(definition.id);
            if (failedLayer) {
              terrainCutouts.current.get(definition.id)?.dispose();
              terrainCutouts.current.delete(definition.id);
              removeLayer(viewer, failedLayer);
              resources.delete(definition.id);
            }
            if (visibleRef.current.has(definition.id)) failedTiles.add(definition.id);
            console.error(`Unable to load ${definition.name}. Check the configured source and local token.`);
            setStatuses((current) => ({ ...current, [definition.id]: "error" }));
          } finally {
            pendingTiles.delete(definition.id);
          }
        })();
      }
    };
    loadVisibleTilesRef.current = loadVisibleTiles;
    loadVisibleTiles();

    const pendingLayers = new Set<string>();
    const failedLayers = new Set<string>();
    let queue = Promise.resolve();
    // Sequential attachment preserves imagery stack order. React cleanup guards
    // late async results when a project changes or StrictMode remounts the app.
    const loadVisibleLayers = () => {
      if (cancelled || viewer.isDestroyed()) return;
      for (const definition of project.layers) {
        if (definition.source.format === "3d-tiles") continue;
        if (!visibleRef.current.has(definition.id)) failedLayers.delete(definition.id);
        if (definition.lazy && !visibleRef.current.has(definition.id)) continue;
        if (resources.has(definition.id) || pendingLayers.has(definition.id) || failedLayers.has(definition.id)) continue;
        pendingLayers.add(definition.id);
        queue = queue.then(async () => {
          if (cancelled || viewer.isDestroyed()) return;
          if (definition.lazy && !visibleRef.current.has(definition.id)) { pendingLayers.delete(definition.id); return; }
          setStatuses((current) => ({ ...current, [definition.id]: "loading" }));
          let pendingLayer: LoadedLayer | undefined;
          try {
            const layer = await loadLayer(definition);
            pendingLayer = layer;
            if (cancelled || viewer.isDestroyed()) {
              if (layer instanceof ImageryLayer && !layer.isDestroyed()) layer.destroy();
              if (layer instanceof GeoJsonDataSource) layer.entities.removeAll();
              return;
            }
            const isRaster = isRasterSource(definition.source);
            // Keep newly constructed rasters hidden until attachment completes.
            // Publish only attached layers so the toggle effect cannot expose one
            // while the attachment promise is pending.
            layer.show = isRaster ? false : visibleRef.current.has(definition.id);
            if (layer instanceof GeoJsonDataSource) setVectorVisibility(layer, layer.show);
            if (definition.kind === "basemap" && layer instanceof ImageryLayer) {
              viewer.imageryLayers.add(layer, 0);
            } else {
              const index = layer instanceof ImageryLayer
                ? project.layers.slice(0, project.layers.indexOf(definition)).filter(previous => resources.get(previous.id) instanceof ImageryLayer).length
                : undefined;
              await attachLayer(viewer, layer, index);
            }
            if (cancelled || viewer.isDestroyed()) {
              removeLayer(viewer, layer);
              return;
            }
            resources.set(definition.id, layer);
            if (isRaster && layer instanceof ImageryLayer) layer.alpha = opacityRef.current.get(definition.id) ?? 1;
            if (definition.opacityControl && layer instanceof GeoJsonDataSource) setVectorOpacity(layer, opacityRef.current.get(definition.id) ?? 1);
            if (layer instanceof ImageryLayer) {
              const handleTileError = createImageryTileErrorHandler(definition, setMapWarning, import.meta.env.DEV, layer.imageryProvider);
              unsubscribe.push(handleTileError.dispose);
              unsubscribe.push(layer.imageryProvider.errorEvent.addEventListener((tileError) => {
                if (cancelled) return;
                if (definition.source.format === "ion-world-imagery" && !isBasemapFallback(layer)) {
                  if (viewer.isDestroyed() || resources.get(definition.id) !== layer) return;
                  tileError.retry = false;
                  // Replace only the failed basemap; preserve overlay order and visibility.
                  const fallback = createBasemapFallback(definition);
                  fallback.show = visibleRef.current.has(definition.id);
                  viewer.imageryLayers.remove(layer, true);
                  viewer.imageryLayers.add(fallback, 0);
                  resources.set(definition.id, fallback);
                  unsubscribe.push(fallback.imageryProvider.errorEvent.addEventListener((error) => {
                    if (!cancelled) handleTileError(error);
                  }));
                  console.warn("Bing Aerial unavailable · OpenStreetMap fallback");
                  setStatuses((current) => ({ ...current, [definition.id]: "fallback" }));
                  viewer.scene.requestRender();
                  return;
                }
                handleTileError(tileError);
              }));
            }
            setStatuses((current) => ({ ...current, [definition.id]: isBasemapFallback(layer) ? "fallback" : "ready" }));
            layer.show = visibleRef.current.has(definition.id);
            if (layer instanceof GeoJsonDataSource) setVectorVisibility(layer, layer.show);
            if (definition.drapeOnModels) syncDrapesRef.current();
            if (layer instanceof GeoJsonDataSource && layer.show
              && definition.source.format === "geojson" && definition.source.autoZoom !== false) {
              await viewer.zoomTo(layer);
            }
            if (!cancelled && !viewer.isDestroyed()) viewer.scene.requestRender();
          } catch (cause) {
            if (cancelled || viewer.isDestroyed()) return;
            if (pendingLayer) removeLayer(viewer, pendingLayer);
            resources.delete(definition.id);
            if (visibleRef.current.has(definition.id)) failedLayers.add(definition.id);
            console.error(`Não foi possível carregar ${definition.name} (${definition.source.format === "geojson" ? definition.source.url : definition.id}).`, cause);
            setStatuses((current) => ({ ...current, [definition.id]: "error" }));
            if (isRasterSource(definition.source)) {
              setMapWarning(`Não foi possível inicializar ${definition.name}. Verifique a configuração, a URL e os níveis de zoom da fonte.`);
            }
          } finally {
            pendingLayers.delete(definition.id);
          }
        });
      }
    };
    loadVisibleLayersRef.current = loadVisibleLayers;
    loadVisibleLayers();

    return () => {
      cancelled = true;
      if (loadVisibleLayersRef.current === loadVisibleLayers) loadVisibleLayersRef.current = null;
      if (loadVisibleTilesRef.current === loadVisibleTiles) loadVisibleTilesRef.current = null;
      if (!viewer.isDestroyed()) viewer.camera.cancelFlight();
      unsubscribe.forEach((remove) => remove());
      for (const cutout of terrainCutouts.current.values()) cutout.dispose();
      terrainCutouts.current.clear();
      for (const drape of drapes.current.values()) {
        if (!drape.tileset.isDestroyed() && drape.tileset.imageryLayers.contains(drape.layer)) drape.tileset.imageryLayers.remove(drape.layer, true);
        else if (!drape.layer.isDestroyed()) drape.layer.destroy();
      }
      drapes.current.clear();
      for (const layer of resources.values()) removeLayer(viewer, layer);
      resources.clear();
      if (!viewer.isDestroyed()) viewer.scene.requestRender();
    };
  }, [viewer, project]);

  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;
    for (const [id, layer] of loaded.current) {
      if (layer instanceof ImageryLayer) assertImageryLayerReady(layer);
      layer.show = visible.has(id);
      if (layer instanceof GeoJsonDataSource) setVectorVisibility(layer, layer.show);
      terrainCutouts.current.get(id)?.setVisible(layer.show);
    }
    syncDrapes();
    loadVisibleTilesRef.current?.();
    loadVisibleLayersRef.current?.();
    viewer.scene.requestRender();
  }, [viewer, visible]);

  function setRasterOpacity(id: string, percent: number): void {
    const definition = project.layers.find((layer) => layer.id === id);
    if (!definition || definition.kind === "basemap"
      || (!isRasterSource(definition.source) && !(definition.source.format === "geojson" && definition.opacityControl))
      || !Number.isFinite(percent)) return;
    const value = Math.min(100, Math.max(0, percent));
    opacityRef.current.set(id, value / 100);
    setRasterOpacities((current) => ({ ...current, [id]: value }));
    const layer = loaded.current.get(id);
    if (!viewer || viewer.isDestroyed()) return;
    if (layer instanceof ImageryLayer && !layer.isDestroyed()) {
      layer.alpha = value / 100;
      if (definition.drapeOnModels) syncDrapes();
    }
    else if (layer instanceof GeoJsonDataSource) setVectorOpacity(layer, value / 100);
    else return;
    viewer.scene.requestRender();
  }

  function getModel(id: string): Cesium3DTileset | null {
    const layer = loaded.current.get(id);
    return layer instanceof Cesium3DTileset && !layer.isDestroyed() ? layer : null;
  }

  return { statuses, mapWarning, rasterOpacities, setRasterOpacity, getModel };
}
