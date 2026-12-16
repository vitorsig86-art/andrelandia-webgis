"""Gera o NDVI em cor (rampa contínua esticada entre os percentis 2 e 98) a partir do ortomosaico multiespectral, e a legenda da interface.

Uso (Python do QGIS):
  python-qgis-ltr.bat scripts/render-ndvi.py <MULTI.tif> <pasta_saida> [pixel_m=0.12]

Só lê o original. MULTI.tif tem 8 bandas: 1-3 RGB, 4 Green, 5 Red, 6 RedEdge, 7 NIR (sensor multiespectral), 8 Alpha.
NDVI = (NIR - Red) / (NIR + Red) com as bandas 7 e 5, depois de reamostrar por média para <pixel_m>.
Saídas em <pasta_saida>:
  ndvi_rgb.tif      RGBA em EPSG:31983, alfa 0 fora da área voada
  legendas.json     acrescenta (ou substitui) a entrada "ndvi": rampa, limites, áreas por classe (ha, %), estatísticas e método
"""
import json, os, sys
import numpy as np
from osgeo import gdal

gdal.UseExceptions()
src_path, out = sys.argv[1], sys.argv[2]
pixel = float(sys.argv[3]) if len(sys.argv) > 3 else 0.12
os.makedirs(out, exist_ok=True)

# Rampa vibrante (vermelho → amarelo → verde), esticada entre os percentis 2 e 98 do NDVI da área.
RAMPA = [(0.0, (215, 48, 39)), (0.2, (244, 109, 67)), (0.4, (253, 224, 139)), (0.6, (217, 239, 139)),
         (0.8, (102, 189, 99)), (1.0, (0, 104, 55))]
# Classes de leitura (limites da legenda de outubro): só para as áreas registradas no legendas.json.
CLASSES = [(0.0, "Água ou sombra", "abaixo de 0", (39, 76, 94)),
           (0.2, "Solo exposto", "0 a 0,20", (166, 90, 58)),
           (0.4, "Vegetação rala", "0,20 a 0,40", (214, 181, 108)),
           (0.6, "Vegetação moderada", "0,40 a 0,60", (145, 168, 106)),
           (0.75, "Vegetação vigorosa", "0,60 a 0,75", (71, 112, 74)),
           (float("inf"), "Vegetação densa", "acima de 0,75", (35, 87, 52))]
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

ds = gdal.Translate("", src_path, format="MEM", bandList=[5, 7, 8], xRes=pixel, yRes=pixel, resampleAlg="average")
red = ds.GetRasterBand(1).ReadAsArray().astype("float32")
nir = ds.GetRasterBand(2).ReadAsArray().astype("float32")
alpha = ds.GetRasterBand(3).ReadAsArray()
soma = nir + red
valido = (alpha > 0) & (soma > 0) & mascara(ds.GetGeoTransform(), ds.GetProjection(), *alpha.shape)
ndvi = np.zeros_like(red)
ndvi[valido] = (nir[valido] - red[valido]) / soma[valido]
del red, nir, soma

v = ndvi[valido]
p2, p50, p98 = (float(x) for x in np.percentile(v, [2, 50, 98]))
lo, hi = round(p2, 2), round(p98, 2)
rgba = np.zeros((4,) + ndvi.shape, "uint8")
f = np.clip((ndvi - lo) / (hi - lo), 0, 1)
for (f0, c0), (f1, c1) in zip(RAMPA[:-1], RAMPA[1:]):
    m = valido & (f >= f0) & (f <= f1); u = (f[m] - f0) / (f1 - f0)
    for k in range(3):
        rgba[k][m] = np.round(c0[k] + (c1[k] - c0[k]) * u).astype("uint8")
del f
classe = np.digitize(ndvi, [c[0] for c in CLASSES[:-1]])
area_px = pixel * pixel / 10000
total = int(valido.sum())
classes = []
for i, (_, nome, faixa, cor) in enumerate(CLASSES):
    n = int((valido & (classe == i)).sum())
    classes.append({"nome": nome, "faixa": faixa, "cor": hexa(cor), "ha": round(n * area_px, 2), "pct": round(100 * n / total, 1)})
rgba[3][valido] = 255

rgba, gt_out = recorta(rgba, ds.GetGeoTransform())
d = gdal.GetDriverByName("GTiff").Create(os.path.join(out, "ndvi_rgb.tif"), rgba.shape[2], rgba.shape[1], 4, gdal.GDT_Byte,
                                          ["COMPRESS=DEFLATE", "TILED=YES", "PHOTOMETRIC=RGB", "ALPHA=YES", "BIGTIFF=IF_SAFER"])
d.SetGeoTransform(gt_out); d.SetProjection(ds.GetProjection())
for i in range(4):
    d.GetRasterBand(i + 1).WriteArray(rgba[i])
d.GetRasterBand(4).SetColorInterpretation(gdal.GCI_AlphaBand)
d.FlushCache(); d = None

legenda = {"tipo": "gradiente", "titulo": "NDVI · vigor da vegetação", "unidade": "", "min": lo, "max": hi,
           "dado_min": round(float(v.min()), 3), "dado_max": round(float(v.max()), 3), "paleta": "vibrante",
           "paradas": [{"posicao": p, "cor": hexa(c)} for p, c in RAMPA], "classes": classes,
           "estatisticas": {"min": round(float(v.min()), 3), "p2": round(p2, 3), "mediana": round(p50, 3), "p98": round(p98, 3), "max": round(float(v.max()), 3)},
           "metodo": f"NDVI = (NIR − Red) / (NIR + Red), bandas 7 e 5 do ortomosaico multiespectral, reamostradas por média para {pixel} m. "
                     "Cor esticada entre os percentis 2 e 98 (abaixo e acima, as cores das pontas); áreas pelas classes da legenda de outubro.",
           "pixel_m": pixel}
lj = os.path.join(out, "legendas.json")
todas = json.load(open(lj, encoding="utf-8")) if os.path.exists(lj) else {}
todas["ndvi"] = legenda
with open(lj, "w", encoding="utf-8") as f:
    json.dump(todas, f, ensure_ascii=False, indent=2)
print(json.dumps({"pixel_m": pixel, "tamanho": [ds.RasterXSize, ds.RasterYSize], **legenda["estatisticas"],
                  "classes": [f'{c["nome"]} {c["ha"]} ha {c["pct"]}%' for c in classes]}, ensure_ascii=False))
