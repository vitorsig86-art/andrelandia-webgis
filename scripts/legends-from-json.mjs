// Gera src/projects/andrelandiaLegends.ts a partir do legendas.json de scripts/render-relief-rasters.py,
// para que a legenda da interface use exatamente a rampa, os limites e as classes dos rasters publicados.
// Uso: node scripts/legends-from-json.mjs <legendas.json>
import { readFileSync, writeFileSync } from "node:fs";

const src = JSON.parse(readFileSync(process.argv[2], "utf8"));
const fmt = (n) => n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const out = {};
for (const [id, l] of Object.entries(src)) {
  if (l.tipo === "gradiente") {
    const ndvi = id === "ndvi";
    // Altimetry: ticks every 20 m, at least 12 m from the ends. NDVI: every 0.2, at least 0.08 from the ends.
    const [step, gap] = ndvi ? [0.2, 0.08] : [20, 12], ticks = [l.min];
    for (let i = Math.ceil(l.min / step); i * step < l.max; i++) { const v = +(i * step).toFixed(2); if (v - l.min >= gap && l.max - v >= gap) ticks.push(v); }
    ticks.push(l.max);
    const fmt2 = (n) => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    out[id] = { type: "gradient", title: ndvi ? "NDVI · vigor da vegetação" : id === "mdt" ? "MDT · cota do terreno" : "MDS · cota da superfície",
      unit: l.unidade || undefined, min: l.min, max: l.max, decimalPlaces: ndvi ? 2 : 0,
      tickValues: ticks, clampedBelow: l.dado_min < l.min, clampedAbove: l.dado_max > l.max,
      gradientStops: l.paradas.map((p) => ({ position: +(p.posicao * 100).toFixed(1), color: p.cor })),
      note: ndvi
        ? `(NIR − Red) / (NIR + Red) do voo multiespectral, de ${fmt2(l.dado_min)} a ${fmt2(l.dado_max)} na moldura do levantamento (mediana ${fmt2(l.estatisticas.mediana)}). Cores esticadas entre os percentis 2 e 98.`
        : `Cota sobre o elipsoide (SIRGAS 2000), de ${fmt(l.dado_min)} a ${fmt(l.dado_max)} m na moldura do levantamento. Cores esticadas entre os percentis 2 e 98.` };
  } else {
    out[id] = { type: "classes", title: l.titulo,
      items: l.classes.map((c) => ({ label: c.nome, ...(c.faixa ? { detail: `(${c.faixa})` } : {}), color: c.cor,
        value: `${c.ha.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ha · ${c.pct.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%` })),
      note: [l.nota, id === "declividade" ? "Classes da Embrapa, sobre o MDT de 1 m." : "Sentido em que a água desce, sobre o MDT de 1 m.", "Áreas dentro da moldura do levantamento."].filter(Boolean).join(" ") };
  }
}
const ts = `// Gerado por scripts/legends-from-json.mjs a partir de legendas.json (render-relief-rasters.py). Não editar à mão.
import type { LegendConfig } from "./types";

export const andrelandiaLegends = ${JSON.stringify(out, null, 2)} satisfies Record<string, LegendConfig>;
`;
writeFileSync("src/projects/andrelandiaLegends.ts", ts);
console.log("legendas:", Object.keys(out).join(", "));
