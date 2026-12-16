import { useEffect, useState } from "react";
import { Cartesian2, Cartographic, Cesium3DTileFeature, ScreenSpaceEventHandler, ScreenSpaceEventType, sampleTerrainMostDetailed, type Cesium3DTileset, type Viewer } from "cesium";
import { createModelHeightAdjustment } from "../cesium/modelHeight";
import "./ModelDevelopmentTools.css";

type Sample = { model: number; terrain: number; delta: number };

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b), n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
};
const fmt = (value: number) => value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Development only. Height offset slider plus an objective measurement: each click on the model
// compares the picked model height with the active terrain height at the same longitude/latitude.
export default function ModelDevelopmentTools({ viewer, tileset, alignment }: {
  viewer: Viewer | null; tileset: Cesium3DTileset | null; alignment: boolean;
}) {
  const [meters, setMeters] = useState(0);
  const [adjustment, setAdjustment] = useState<ReturnType<typeof createModelHeightAdjustment> | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [samples, setSamples] = useState<Sample[]>([]);

  useEffect(() => {
    setMeters(0);
    if (!alignment || !tileset || tileset.isDestroyed()) { setAdjustment(null); return; }
    const controller = createModelHeightAdjustment(tileset);
    setAdjustment(controller);
    return () => { controller.reset(); if (viewer && !viewer.isDestroyed()) viewer.scene.requestRender(); };
  }, [tileset, alignment, viewer]);

  useEffect(() => {
    if (!measuring || !viewer || viewer.isDestroyed() || !tileset) return;
    const handler = new ScreenSpaceEventHandler(viewer.scene.canvas);
    handler.setInputAction(async (event: { position: Cartesian2 }) => {
      const picked = viewer.scene.pick(event.position);
      if (!(picked instanceof Cesium3DTileFeature) && picked?.primitive !== tileset) return; // only clicks on the model
      const position = viewer.scene.pickPosition(event.position);
      if (!position) return;
      const onModel = Cartographic.fromCartesian(position);
      const [onTerrain] = await sampleTerrainMostDetailed(viewer.scene.terrainProvider, [Cartographic.clone(onModel)]);
      if (!onTerrain || !Number.isFinite(onTerrain.height)) return;
      const sample = { model: onModel.height, terrain: onTerrain.height, delta: onModel.height - onTerrain.height };
      console.log("Modelo × terreno", { ...sample, longitude: onModel.longitude * 180 / Math.PI, latitude: onModel.latitude * 180 / Math.PI });
      setSamples((current) => [...current, sample]);
    }, ScreenSpaceEventType.LEFT_CLICK);
    return () => handler.destroy();
  }, [measuring, viewer, tileset]);

  function change(value: number) {
    if (!Number.isFinite(value)) return;
    setMeters(value);
    adjustment?.set(value);
    if (viewer && !viewer.isDestroyed()) viewer.scene.requestRender();
  }

  const deltas = samples.map((s) => s.delta);
  const med = deltas.length ? median(deltas) : undefined;
  const spread = deltas.length > 1 ? Math.max(...deltas) - Math.min(...deltas) : undefined;

  return <>
    {alignment && <section className="model-alignment-dev" aria-label="Ajuste de modelo em desenvolvimento">
      <label>Ajustar altura 3D (m)<input type="number" value={meters} step={0.01} disabled={!adjustment} onChange={event => change(Number(event.currentTarget.value))} /></label>
      <input aria-label="Altura relativa do modelo" type="range" min={-10} max={10} step={0.01} value={meters} disabled={!adjustment} onChange={event => change(Number(event.currentTarget.value))} />
      <button type="button" disabled={!adjustment} onClick={() => change(0)}>Restaurar transformação configurada</button>
      <hr />
      <button type="button" aria-pressed={measuring} disabled={!tileset} onClick={() => setMeasuring((m) => !m)}>{measuring ? "Parar medição" : "Medir modelo × terreno"}</button>
      {measuring && <p className="model-alignment-hint">Clique no modelo em pontos firmes (estrada, chão limpo, laje). Desnível = cota no modelo − cota do terreno ativo, no mesmo ponto.</p>}
      {samples.length > 0 && <div className="model-alignment-result">
        <p>{samples.length} ponto(s) · mediana <b>{fmt(med!)} m</b>{spread !== undefined && <> · variação {fmt(spread)} m</>}</p>
        <ol>{samples.slice(-8).map((s, i) => <li key={i}>{fmt(s.delta)} m <small>(modelo {fmt(s.model)} · terreno {fmt(s.terrain)})</small></li>)}</ol>
        <button type="button" disabled={!adjustment || med === undefined} onClick={() => change(meters - med!)}>Aplicar −mediana à altura</button>
        <button type="button" onClick={() => setSamples([])}>Limpar pontos</button>
      </div>}
    </section>}
  </>;
}
