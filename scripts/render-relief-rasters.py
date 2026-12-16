"""Gera os rasters temáticos de relevo (cor documentada) e os metadados das legendas da interface.

Uso (Python do QGIS):
  python-qgis-ltr.bat scripts/render-relief-rasters.py <MDT3.tif> <MDS.tif> <pasta_saida>

Só lê os originais. Saídas em <pasta_saida>:
  mdt_rgb.tif, mds_rgb.tif      altimetria, rampa contínua entre a cota mínima e a máxima (grade original)
  declividade_rgb.tif           classes da Embrapa em %, sobre o MDT reamostrado para 1 m (média)
  orientacao_rgb.tif            8 faces + plano (declividade < 3%), sobre o mesmo MDT de 1 m
  legendas.json                 rampa, limites, classes, áreas (ha, %) e método de cada produto
Todos em EPSG:31983, RGBA (alfa 0 fora do levantamento). As cores são as da maquete interativa.
"""
import json, os, sys
import numpy as np
from osgeo import gdal

gdal.UseExceptions()
mdt_path, mds_path, out = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(out, exist_ok=True)

RAMPAS = {
    # terrosa: a da maquete interativa
    "terrosa": [(0.0, (43, 122, 61)), (0.25, (156, 201, 90)), (0.5, (241, 224, 138)), (0.75, (201, 139, 74)), (1.0, (122, 80, 52))],
    # vibrante: espectral no estilo turbo (azul nas cotas baixas, vermelho nas altas), sem os extremos escuros
    "vibrante": [(0.0, (65, 69, 171)), (0.12, (70, 117, 237)), (0.25, (57, 162, 252)), (0.37, (27, 207, 212)), (0.5, (36, 236, 166)),
                 (0.62, (97, 252, 108)), (0.72, (164, 252, 59)), (0.82, (209, 232, 52)), (0.9, (243, 198, 58)), (0.95, (254, 155, 45)), (1.0, (210, 49, 5))],
    # qtm: a dos tiles de outubro (pseudocor de altitude do Quick Terrain Modeler), medida pixel a pixel
    # contra o MDT nos tiles z17 publicados; esticada entre os percentis 2 e 98 das cotas
    "qtm": [(0.0, (0, 1, 224)), (0.104, (0, 115, 228)), (0.211, (0, 214, 187)), (0.32, (0, 218, 71)), (0.427, (39, 210, 0)),
            (0.536, (155, 212, 0)), (0.644, (218, 183, 0)), (0.751, (219, 122, 0)), (0.86, (216, 64, 0)), (0.967, (224, 11, 0)), (1.0, (218, 0, 0))],
}
PALETA = os.environ.get("PALETA_ALTIMETRIA", "qtm")
ESTICA = PALETA == "qtm"  # True: cor entre os percentis 2 e 98; abaixo e acima, as cores das pontas
RAMPA = RAMPAS[PALETA]
DECL = [(3, "Plano", "0–3%", (26, 122, 60)), (8, "Suave ondulado", "3–8%", (92, 184, 92)), (20, "Ondulado", "8–20%", (214, 224, 60)),
        (45, "Forte ondulado", "20–45%", (247, 168, 35)), (75, "Montanhoso", "45–75%", (224, 69, 43)), (float("inf"), "Escarpado", "acima de 75%", (139, 26, 26))]
FACES = [("N", (215, 48, 31)), ("NE", (242, 142, 43)), ("L", (237, 201, 72)), ("SE", (140, 198, 63)),
         ("S", (44, 165, 141)), ("SO", (58, 143, 214)), ("O", (91, 91, 214)), ("NO", (180, 90, 201))]
PLANO = (189, 189, 189)
hexa = lambda c: "#%02x%02x%02x" % c

# Opcional: MOLDURA=<polígono GeoJSON no mesmo SRC dos rasters>. Fora dele fica transparente, a saída é cortada
# no retângulo da moldura e as estatísticas (esticada da cor, áreas das classes) valem só para dentro dela.
MOLDURA = os.environ.get("MOLDURA")


def mascara(gt, proj, h, w):
    if not MOLDURA:
        return np.ones((h, w), bool)
    m = gdal.GetDriverByName("MEM").Create("", w, h, 1, gdal.GDT_Byte)
    m.SetGeoTransform(gt); m.SetProjection(proj)
    gdal.Rasterize(m, gdal.OpenEx(MOLDURA), burnValues=[1])
    return m.GetRasterBand(1).ReadAsArray() > 0


def recorta(rgba, gt):
    if not MOLDURA:
        return rgba, gt
    a = rgba[3] > 0
    r = np.where(a.any(1))[0]; c = np.where(a.any(0))[0]
    r0, r1, c0, c1 = r[0], r[-1] + 1, c[0], c[-1] + 1
    return rgba[:, r0:r1, c0:c1], (gt[0] + c0 * gt[1], gt[1], gt[2], gt[3] + r0 * gt[5], gt[4], gt[5])


def ler(path):
    ds = gdal.Open(path); b = ds.GetRasterBand(1)
    a = b.ReadAsArray().astype("float32"); nd = b.GetNoDataValue()
    valido = np.isfinite(a) & (a != nd) if nd is not None else np.isfinite(a)
    return ds, a, valido


def gravar(ref, rgba, nome, gt=None, proj=None):
    rgba, gt = recorta(rgba, gt or ref.GetGeoTransform())
    h, w = rgba.shape[1:]
    d = gdal.GetDriverByName("GTiff").Create(os.path.join(out, nome), w, h, 4, gdal.GDT_Byte,
                                              ["COMPRESS=DEFLATE", "TILED=YES", "PHOTOMETRIC=RGB", "ALPHA=YES"])
    d.SetGeoTransform(gt); d.SetProjection(proj or ref.GetProjection())
    for i in range(4):
        d.GetRasterBand(i + 1).WriteArray(rgba[i])
    d.GetRasterBand(4).SetColorInterpretation(gdal.GCI_AlphaBand)
    d.FlushCache(); d = None


def rampa(f):
    f = np.clip(f, 0, 1); out_ = np.zeros((3,) + f.shape, "float32")
    for (f0, c0), (f1, c1) in zip(RAMPA[:-1], RAMPA[1:]):
        m = (f >= f0) & (f <= f1); u = (f[m] - f0) / (f1 - f0)
        for k in range(3):
            out_[k][m] = c0[k] + (c1[k] - c0[k]) * u
    return out_


def altimetria(path, nome, titulo):
    ds, z, ok = ler(path)
    ok &= mascara(ds.GetGeoTransform(), ds.GetProjection(), *z.shape)
    dmin, dmax = float(z[ok].min()), float(z[ok].max())
    if ESTICA:
        p2, p98 = np.percentile(z[ok], [2, 98]); zmin, zmax = float(np.floor(p2)), float(np.ceil(p98))
    else:
        zmin, zmax = float(np.floor(dmin)), float(np.ceil(dmax))
    cor = rampa((z - zmin) / (zmax - zmin))
    rgba = np.zeros((4,) + z.shape, "uint8"); rgba[:3] = np.where(ok, cor, 0).astype("uint8"); rgba[3] = np.where(ok, 255, 0)
    gravar(ds, rgba, nome)
    faixa = ("cor esticada entre os percentis 2 e 98 das cotas (abaixo e acima, as cores das pontas)" if ESTICA
             else "cor contínua da menor à maior cota do levantamento")
    return {"tipo": "gradiente", "titulo": titulo, "unidade": "m", "min": zmin, "max": zmax,
            "dado_min": round(dmin, 2), "dado_max": round(dmax, 2), "paleta": PALETA,
            "paradas": [{"posicao": p, "cor": hexa(c)} for p, c in RAMPA],
            "metodo": f"Cota do {titulo.split(' ')[0]} (altura elipsoidal, SIRGAS 2000), {faixa}, arredondadas ao metro.",
            "pixel_m": round(ds.GetGeoTransform()[1], 3)}


legendas = {"mdt": altimetria(mdt_path, "mdt_rgb.tif", "MDT · altimetria do terreno"),
            "mds": altimetria(mds_path, "mds_rgb.tif", "MDS · altimetria da superfície")}

# MDT de 1 m (média) para declividade e orientação: na grade de 0,17 m o relevo fica ruidoso.
ds1 = gdal.Warp("/vsimem/mdt1.tif", mdt_path, xRes=1, yRes=1, resampleAlg="average", targetAlignedPixels=True, srcNodata=-32767, dstNodata=-32767)
ds_s = gdal.DEMProcessing("/vsimem/decl.tif", ds1, "slope", slopeFormat="percent", computeEdges=False)
ds_a = gdal.DEMProcessing("/vsimem/asp.tif", ds1, "aspect", computeEdges=False)
s = ds_s.GetRasterBand(1).ReadAsArray(); a = ds_a.GetRasterBand(1).ReadAsArray()
gt1, pj1 = ds1.GetGeoTransform(), ds1.GetProjection()
ok1 = np.isfinite(s) & (s >= 0) & (s != -9999) & mascara(gt1, pj1, *s.shape)
area_cel = abs(gt1[1] * gt1[5]); n_ok = int(ok1.sum())

idx = np.full(s.shape, -1, "int16"); lim_ant = -np.inf
for i, (lim, *_r) in enumerate(DECL):
    idx[ok1 & (s >= lim_ant) & (s < lim)] = i; lim_ant = lim
rgba = np.zeros((4,) + s.shape, "uint8")
classes = []
for i, (lim, nomec, faixa, cor) in enumerate(DECL):
    m = idx == i
    for k in range(3): rgba[k][m] = cor[k]
    classes.append({"nome": nomec, "faixa": faixa, "cor": hexa(cor), "ha": round(m.sum() * area_cel / 1e4, 2), "pct": round(100 * m.sum() / n_ok, 1)})
rgba[3] = np.where(idx >= 0, 255, 0)
gravar(None, rgba, "declividade_rgb.tif", gt1, pj1)
legendas["declividade"] = {"tipo": "classes", "titulo": "Declividade", "unidade": "%", "classes": classes,
    "metodo": "Declividade em % (Horn, 3 × 3) sobre o MDT reamostrado para 1 m pela média; classes de relevo da Embrapa.", "pixel_m": 1.0}

okf = ok1 & np.isfinite(a) & (a >= 0)
plano = okf & (s < 3)
face = np.where(okf & ~plano, np.floor(((a + 22.5) % 360) / 45).astype("int16"), -1)
rgba = np.zeros((4,) + s.shape, "uint8"); classes = []
for i, (nomef, cor) in enumerate(FACES):
    m = face == i
    for k in range(3): rgba[k][m] = cor[k]
    classes.append({"nome": "Face " + nomef, "cor": hexa(cor), "ha": round(m.sum() * area_cel / 1e4, 2), "pct": round(100 * m.sum() / n_ok, 1)})
for k in range(3): rgba[k][plano] = PLANO[k]
classes.append({"nome": "Plano*", "cor": hexa(PLANO), "ha": round(plano.sum() * area_cel / 1e4, 2), "pct": round(100 * plano.sum() / n_ok, 1)})
rgba[3] = np.where(okf, 255, 0)
gravar(None, rgba, "orientacao_rgb.tif", gt1, pj1)
legendas["orientacao"] = {"tipo": "classes", "titulo": "Orientação das vertentes", "unidade": "", "classes": classes,
    "nota": "*Plano: declividade abaixo de 3%, onde a direção não tem sentido.",
    "metodo": "Orientação (Horn) sobre o MDT de 1 m, agrupada em 8 faces de 45°, sentido em que a água desce.", "pixel_m": 1.0}

with open(os.path.join(out, "legendas.json"), "w", encoding="utf-8") as f:
    json.dump(legendas, f, ensure_ascii=False, indent=2)
print(json.dumps({k: {kk: v[kk] for kk in v if kk in ("min", "max")} or [c["nome"] + " " + str(c["pct"]) + "%" for c in v["classes"]] for k, v in legendas.items()}, ensure_ascii=False))
