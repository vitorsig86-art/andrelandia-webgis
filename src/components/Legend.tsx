import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { LegendConfig } from "../projects/types";
import "./Legend.css";

type LegendProps = LegendConfig & {
  visibility: boolean;
  compact?: boolean;
  formatValue?: (value: number) => string;
};

function LegendFrame({ title, image = false, compact = false, children }: { title: string; image?: boolean; compact?: boolean; children: ReactNode }) {
  const [mobile, setMobile] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const containerRef = useRef<HTMLElement>(null);
  const contentId = useId();

  useEffect(() => {
    const query = window.matchMedia("(max-width: 760px)");
    function updateMobile() {
      setMobile(query.matches);
      if (!query.matches) setExpanded(false);
    }
    updateMobile();
    query.addEventListener("change", updateMobile);
    return () => query.removeEventListener("change", updateMobile);
  }, []);

  useEffect(() => {
    if (!mobile || !expanded) return;
    function collapseOutside(event: PointerEvent) {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) setExpanded(false);
    }
    function collapseOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setExpanded(false);
    }
    document.addEventListener("pointerdown", collapseOutside, true);
    document.addEventListener("keydown", collapseOnEscape);
    return () => {
      document.removeEventListener("pointerdown", collapseOutside, true);
      document.removeEventListener("keydown", collapseOnEscape);
    };
  }, [mobile, expanded]);

  if (compact) {
    return (
      <section ref={containerRef} className={`raster-legend raster-legend-compact${image ? " raster-legend-image" : ""}${expanded ? " is-expanded" : ""}`} aria-label={`Legenda: ${title}`}>
        <div id={contentId} className="raster-legend-compact-content">
          <h2 className="raster-legend-compact-title">{title}</h2>
          {children}
        </div>
        <button
          type="button"
          className="raster-legend-chip"
          aria-controls={contentId}
          aria-expanded={expanded}
          aria-label={`${expanded ? "Fechar" : "Abrir"} legenda: ${title}`}
          onClick={() => setExpanded((current) => !current)}
        >
          {title}
        </button>
      </section>
    );
  }

  const action = expanded ? "Toque para reduzir a legenda" : "Toque para ampliar a legenda";
  return (
    <section
      ref={containerRef}
      className={`raster-legend${image ? " raster-legend-image" : ""}${mobile && expanded ? " is-expanded" : ""}`}
      aria-label={mobile ? `${action}: ${title}` : `Legenda: ${title}`}
      role={mobile ? "button" : undefined}
      tabIndex={mobile ? 0 : undefined}
      aria-expanded={mobile ? expanded : undefined}
      title={mobile ? action : undefined}
      onClick={mobile ? () => setExpanded((current) => !current) : undefined}
      onKeyDown={mobile ? (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          setExpanded((current) => !current);
        }
      } : undefined}
    >
      {children}
    </section>
  );
}

export function Legend(props: LegendProps) {
  if (!props.visibility) return null;
  if (props.type === "image") {
    return (
      <LegendFrame title={props.title} image compact={props.compact}>
        <img src={props.imageUrl} alt={props.imageAlt} />
      </LegendFrame>
    );
  }

  // Classes: one swatch per class, built from the layer metadata (no raster legend).
  if (props.type === "classes") {
    return (
      <LegendFrame title={props.title} compact={props.compact}>
        <h2 className="raster-legend-title">{props.title}</h2>
        <ul className="raster-legend-classes">
          {props.items.map((item) => (
            <li key={item.label}>
              <span className="raster-legend-swatch" aria-hidden="true" style={{ background: item.color }} />
              <span className="raster-legend-class-label">{item.label}{item.detail && <small> {item.detail}</small>}</span>
              {item.value && <span className="raster-legend-class-value">{item.value}</span>}
            </li>
          ))}
        </ul>
        {props.note && <p className="raster-legend-note">{props.note}</p>}
      </LegendFrame>
    );
  }

  const { title, min, max, tickValues, gradientStops, decimalPlaces, unit, clampedBelow, clampedAbove, note } = props;
  const formatValue = props.formatValue ?? ((value: number) => decimalPlaces === undefined ? String(value) : value.toFixed(decimalPlaces));
  if (max <= min) return null;

  const gradient = [...gradientStops]
    .sort((a, b) => a.position - b.position)
    .map((stop) => `${stop.color} ${stop.position}%`)
    .join(", ");
  const label = (value: number) => {
    const prefix = value === min && clampedBelow ? "≤ " : value === max && clampedAbove ? "≥ " : "";
    return `${prefix}${formatValue(value)}${unit ? ` ${unit}` : ""}`;
  };

  return (
    <LegendFrame title={title} compact={props.compact}>
      <h2 className="raster-legend-title">{title}</h2>
      <div className="raster-legend-scale">
        <div className="raster-legend-gradient" aria-hidden="true" style={{ background: `linear-gradient(to top, ${gradient})` }} />
        {tickValues.filter((value) => value >= min && value <= max).map((value) => (
          <div key={value} className="raster-legend-tick" style={{ top: `${(max - value) / (max - min) * 100}%` }}>
            <span className="raster-legend-mark" aria-hidden="true" />
            <span>{label(value)}</span>
          </div>
        ))}
      </div>
      {note && <p className="raster-legend-note">{note}</p>}
    </LegendFrame>
  );
}
