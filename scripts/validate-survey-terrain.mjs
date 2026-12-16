// Compara a cota que o Cesium devolve (sampleTerrainMostDetailed) com o MDT original,
// no terreno do levantamento (asset do ion) e no Cesium World Terrain.
// Uso: node scripts/validate-survey-terrain.mjs .verification/terrain-points.csv [assetId]
// Token: VITE_CESIUM_TERRAIN_TOKEN ou VITE_CESIUM_ION_TOKEN do ambiente ou do .env.local (nunca impresso).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { Cartographic, CesiumTerrainProvider, Ion, sampleTerrainMostDetailed } from "cesium";

const [csvPath = ".verification/terrain-points.csv", assetArg = "6260832"] = process.argv.slice(2);
function envValue(name) {
  if (process.env[name]) return process.env[name].trim();
  if (!existsSync(".env.local")) return "";
  const line = readFileSync(".env.local", "utf8").split(/\r?\n/).find((l) => l.startsWith(name + "="));
  return line ? line.slice(name.length + 1).trim().replace(/^["']|["']$/g, "") : "";
}
Ion.defaultAccessToken = envValue("VITE_CESIUM_TERRAIN_TOKEN") || envValue("VITE_CESIUM_ION_TOKEN");
if (!Ion.defaultAccessToken) throw new Error("Sem token do ion no ambiente ou no .env.local.");

const points = readFileSync(csvPath, "utf8").trim().split(/\r?\n/).slice(1).map((l) => l.split(",").map(Number));
const stats = (d) => {
  const a = d.map(Math.abs).sort((x, y) => x - y), n = d.length;
  const mean = d.reduce((s, v) => s + v, 0) / n;
  return { n, media_m: +mean.toFixed(3), rmse_m: +Math.sqrt(d.reduce((s, v) => s + v * v, 0) / n).toFixed(3),
    mediana_abs_m: +a[Math.floor(n / 2)].toFixed(3), p95_abs_m: +a[Math.floor(n * 0.95)].toFixed(3), max_abs_m: +a[n - 1].toFixed(3) };
};
async function sample(provider) {
  const pos = points.map(([lon, lat]) => Cartographic.fromDegrees(lon, lat));
  const out = await sampleTerrainMostDetailed(provider, pos);
  return out.map((c, i) => c.height - points[i][2]);
}
const survey = await CesiumTerrainProvider.fromIonAssetId(Number(assetArg));
const world = await CesiumTerrainProvider.fromIonAssetId(1);
const dSurvey = await sample(survey);
const dWorld = await sample(world);
const result = { data: new Date().toISOString(), assetId: Number(assetArg), pontos: csvPath,
  diferenca: "cota do Cesium menos cota do MDT (m)",
  terreno_levantamento: stats(dSurvey), cesium_world_terrain: stats(dWorld) };
writeFileSync(".verification/terrain-validation.json", JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
