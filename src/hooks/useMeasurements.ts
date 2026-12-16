import { useEffect, useRef, useState } from "react";
import { Cartesian2, Cartesian3, CustomDataSource, ScreenSpaceEventHandler, ScreenSpaceEventType, type Entity, type Viewer } from "cesium";
import { drawMeasurement, layoutHeightLabels } from "../cesium/measurementGraphics";
import { measurementText, pickMeasurementPosition, pickHeightPosition, sameHeightSurface, type MeasurementTool } from "../cesium/measurementUtils";
import { RENDER_RECOVERY_EVENT } from "./useCesiumViewer";

interface MeasurementState {
  ready: boolean;
  active: MeasurementTool | null;
  pointCount: number;
  completed: number;
  result: string;
  message: string;
}
const initialState: MeasurementState = { ready: false, active: null, pointCount: 0, completed: 0, result: "", message: "" };
interface MeasurementActions {
  select: (tool: MeasurementTool) => void;
  clear: () => void;
  finish: () => void;
  cancel: () => void;
}

export function useMeasurements(viewer: Viewer | null) {
  const [state, setState] = useState(initialState);
  const actions = useRef<MeasurementActions | null>(null);

  useEffect(() => {
    setState(initialState);
    if (!viewer || viewer.isDestroyed()) return;
    const source = new CustomDataSource("cardeal-measurements");
    const handler = new ScreenSpaceEventHandler(viewer.canvas);
    let disposed = false;
    let ready = false;
    let active: MeasurementTool | null = null;
    let points: Cartesian3[] = [];
    let draft: Entity[] = [];
    let completed = 0;
    let heightGraphics: Entity[] = [];
    // An error in one measurement drops only the measurement in progress; the map keeps running.
    function recover(cause: unknown) {
      console.error("Measurement error", cause);
      if (disposed) return;
      try { resetDraft(); } catch { /* Keep recovering even if the draft is inconsistent. */ }
      setState((current) => ({ ...current, pointCount: 0, result: "", message: "Não foi possível concluir esta medição. Ela foi descartada; clique para começar outra." }));
      render();
    }
    function guard<Args extends unknown[]>(fn: (...args: Args) => void) {
      return (...args: Args) => { try { fn(...args); } catch (cause) { recover(cause); } };
    }
    const removeLabelLayout = viewer.scene.postRender.addEventListener(guard(() => {
      if (!disposed && layoutHeightLabels(source, viewer.scene)) render();
    }));
    const onRenderRecovery = () => { if (points.length || draft.length) recover(new Error("Render error during measurement")); };
    window.addEventListener(RENDER_RECOVERY_EVENT, onRenderRecovery);
    let lastScreen: Cartesian2 | null = null;
    let lastMove = 0;
    const pending = new Map<ReturnType<typeof setTimeout>, { point: Cartesian3; screen: Cartesian2 }>();
    const originalTabIndex = viewer.canvas.getAttribute("tabindex");
    if (originalTabIndex === null) viewer.canvas.setAttribute("tabindex", "0");
    let defaultDoubleClick: ReturnType<ScreenSpaceEventHandler["getInputAction"]>;
    let suspendedDoubleClick = false;

    function render() { if (!disposed && !viewer!.isDestroyed()) viewer!.scene.requestRender(); }
    function removeDraft() { draft.forEach((entity) => source.entities.remove(entity)); draft = []; }
    function removeHeight() {
      if (!heightGraphics.length) return;
      heightGraphics.forEach((entity) => source.entities.remove(entity)); heightGraphics = [];
      completed--;
    }
    function clearPending() { pending.forEach((_value, timer) => clearTimeout(timer)); pending.clear(); }
    function resetDraft() { clearPending(); removeDraft(); points = []; lastScreen = null; }
    function restoreDoubleClick() {
      if (!suspendedDoubleClick || viewer!.isDestroyed()) return;
      if (defaultDoubleClick && !viewer!.screenSpaceEventHandler.getInputAction(ScreenSpaceEventType.LEFT_DOUBLE_CLICK)) {
        viewer!.screenSpaceEventHandler.setInputAction(defaultDoubleClick, ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
      }
      suspendedDoubleClick = false;
    }
    function cancel() {
      resetDraft(); removeHeight(); active = null;
      handler.removeInputAction(ScreenSpaceEventType.LEFT_CLICK);
      handler.removeInputAction(ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
      handler.removeInputAction(ScreenSpaceEventType.MOUSE_MOVE);
      restoreDoubleClick();
      setState((current) => ({ ...current, active: null, pointCount: 0, completed, message: "Desenho cancelado.", result: "" }));
      render();
    }
    function updateDraft(hover?: Cartesian3) {
      removeDraft();
      if (!active || !points.length) return;
      const preview = hover && Cartesian3.distance(points[points.length - 1], hover) > 0.001 ? [...points, hover] : points;
      let text: string;
      try {
        text = measurementText(active, preview);
        draft = drawMeasurement(source, active, preview, text);
      } catch (error) {
        text = error instanceof Error ? error.message : "Medição inválida.";
        draft = drawMeasurement(source, active, points.slice(0, 1), "");
      }
      setState((current) => ({ ...current, pointCount: points.length, result: text, message: "" }));
      render();
    }
    function finish() {
      // Enter commits clicks waiting for double-click disambiguation.
      const waiting = [...pending.values()]; clearPending();
      waiting.forEach(({ point, screen }) => addPoint(point, screen));
      if (!active) return;
      if (active === "area" && points.length > 3 && Cartesian3.distance(points[0], points[points.length - 1]) < 0.001) points.pop();
      const minimum = active === "area" ? 3 : active === "coordinates" ? 1 : 2;
      if (points.length < minimum) {
        setState((current) => ({ ...current, message: `Selecione pelo menos ${minimum} pontos.` })); return;
      }
      let text: string;
      try { text = measurementText(active, points); }
      catch (error) { setState((current) => ({ ...current, message: error instanceof Error ? error.message : "Medição inválida." })); return; }
      removeDraft();
      const finalized = drawMeasurement(source, active, points, text);
      if (active === "height") heightGraphics = finalized;
      completed++; points = []; lastScreen = null;
      setState((current) => ({ ...current, pointCount: 0, completed, result: text, message: "Medição concluída. Clique para iniciar outra." }));
      render();
    }
    function addPoint(point: Cartesian3, screen: Cartesian2) {
      if (!active || disposed || viewer!.isDestroyed()) return;
      if (points.length >= 128) { setState((current) => ({ ...current, message: "Limite de 128 pontos. Finalize a medição." })); return; }
      if (points.length && Cartesian3.distance(points[points.length - 1], point) < 0.001) return;
      if (active === "height") {
        if (points.length && !sameHeightSurface(points[0], point)) {
          setState((current) => ({ ...current, message: "A e B devem pertencer à mesma superfície. Reinicie para medir outra superfície." })); return;
        }
        if (!points.length) removeHeight();
      }
      points.push(point); lastScreen = Cartesian2.clone(screen);
      updateDraft();
      if (active === "coordinates" || (active === "height" && points.length === 2)) finish();
    }
    function pick(screen: Cartesian2) {
      const point = active === "height" ? pickHeightPosition(viewer!, screen, source.entities) : pickMeasurementPosition(viewer!, screen);
      if (!point) setState((current) => ({ ...current, message: "Não foi possível capturar a superfície. No modelo 3D, aguarde o carregamento e use profundidade compatível." }));
      return point;
    }
    function select(tool: MeasurementTool) {
      if (!ready || disposed || viewer!.isDestroyed()) return;
      if (active === tool) { cancel(); return; }
      resetDraft(); removeHeight(); active = tool;
      // Suspend only Cesium's entity-tracking double-click while drawing; restore on exit.
      if (!suspendedDoubleClick) {
        defaultDoubleClick = viewer!.screenSpaceEventHandler.getInputAction(ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
        viewer!.screenSpaceEventHandler.removeInputAction(ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
        suspendedDoubleClick = true;
      }
      setState((current) => ({ ...current, active: tool, pointCount: 0, completed, result: "", message: "" }));
      handler.setInputAction(guard((event: { position: Cartesian2 }) => {
        viewer!.canvas.focus({ preventScroll: true });
        const point = pick(event.position);
        if (!point) return;
        const screen = Cartesian2.clone(event.position);
        if (active === "coordinates" || active === "height") { addPoint(point, screen); return; }
        // Delay commit, not picking, so double-click finishes without a duplicate vertex.
        const timer = setTimeout(guard(() => {
          pending.delete(timer); addPoint(point, screen);
        }), 250);
        pending.set(timer, { point, screen });
      }), ScreenSpaceEventType.LEFT_CLICK);
      handler.setInputAction(guard((event: { position: Cartesian2 }) => {
        if (active !== "distance" && active !== "area") return;
        const waiting = [...pending.values()]; clearPending();
        const earlier = waiting.filter(({ screen }) => Cartesian2.distance(screen, event.position) > 5);
        earlier.forEach(({ point, screen }) => addPoint(point, screen));
        if (!lastScreen || Cartesian2.distance(lastScreen, event.position) > 5) {
          const endpoint = waiting.find(({ screen }) => Cartesian2.distance(screen, event.position) <= 5)?.point ?? pick(event.position);
          if (endpoint) addPoint(endpoint, event.position);
        }
        finish();
      }), ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
      handler.setInputAction(guard((event: { endPosition: Cartesian2 }) => {
        if (!points.length || performance.now() - lastMove < 80) return;
        lastMove = performance.now();
        const point = active === "height" ? pickHeightPosition(viewer!, event.endPosition, source.entities) : pickMeasurementPosition(viewer!, event.endPosition);
        updateDraft(active === "height" && point && !sameHeightSurface(points[0], point) ? undefined : point);
      }), ScreenSpaceEventType.MOUSE_MOVE);
      render();
    }
    function clear() {
      cancel(); source.entities.removeAll(); completed = 0;
      setState((current) => ({ ...current, completed: 0, result: "", message: "Medições removidas." })); render();
    }
    function keydown(event: KeyboardEvent) {
      if (!active || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable)) return;
      if (event.key === "Escape") { event.preventDefault(); cancel(); }
      if (event.key === "Enter" && (active === "distance" || active === "area") && event.target === viewer!.canvas) {
        event.preventDefault(); finish();
      }
    }
    const api = { select: guard(select), clear: guard(clear), finish: guard(finish), cancel: guard(cancel) };
    actions.current = api;
    const guardedKeydown = guard(keydown);
    document.addEventListener("keydown", guardedKeydown);
    void viewer.dataSources.add(source).then(() => {
      if (disposed || viewer.isDestroyed()) {
        if (!viewer.isDestroyed()) viewer.dataSources.remove(source, true);
        return;
      }
      ready = true; setState((current) => ({ ...current, ready: true })); render();
    }).catch(() => {
      if (!disposed) setState((current) => ({ ...current, message: "Não foi possível iniciar as medições." }));
    });
    return () => {
      disposed = true; removeLabelLayout(); window.removeEventListener(RENDER_RECOVERY_EVENT, onRenderRecovery); clearPending(); restoreDoubleClick();
      document.removeEventListener("keydown", guardedKeydown); handler.destroy();
      if (actions.current === api) actions.current = null;
      if (originalTabIndex === null) viewer.canvas.removeAttribute("tabindex");
      if (!viewer.isDestroyed()) { viewer.dataSources.remove(source, true); viewer.scene.requestRender(); }
    };
  }, [viewer]);

  return {
    ...state,
    select: (tool: MeasurementTool) => actions.current?.select(tool),
    clear: () => actions.current?.clear(),
    finish: () => actions.current?.finish(),
    cancel: () => actions.current?.cancel(),
  };
}
