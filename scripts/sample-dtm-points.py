"""Sorteia pontos válidos do MDT original e grava lon/lat/cota para validar o terreno do Cesium.

Uso (Python do QGIS): python-qgis-ltr.bat scripts/sample-dtm-points.py <mdt.tif> <saida.csv> [n=300] [semente=2026]
Só lê o GeoTIFF. Cota = valor da célula (altura elipsoidal, como o MDT foi gerado).
"""
import csv, sys
import numpy as np
from osgeo import gdal, osr

gdal.UseExceptions()
src, out = sys.argv[1], sys.argv[2]
n = int(sys.argv[3]) if len(sys.argv) > 3 else 300
rng = np.random.default_rng(int(sys.argv[4]) if len(sys.argv) > 4 else 2026)
ds = gdal.Open(src)
band = ds.GetRasterBand(1)
z = band.ReadAsArray()
nodata = band.GetNoDataValue()
rows, cols = np.nonzero(z != nodata)
pick = rng.choice(len(rows), size=n, replace=False)
gt = ds.GetGeoTransform()
s = osr.SpatialReference(); s.ImportFromWkt(ds.GetProjection())
t = osr.SpatialReference(); t.ImportFromEPSG(4326); t.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
s.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
tr = osr.CoordinateTransformation(s, t)
with open(out, "w", newline="") as f:
    w = csv.writer(f); w.writerow(["lon", "lat", "z_mdt"])
    for i in pick:
        r, c = rows[i], cols[i]
        x = gt[0] + (c + 0.5) * gt[1]; y = gt[3] + (r + 0.5) * gt[5]
        lon, lat, _ = tr.TransformPoint(x, y)
        w.writerow([f"{lon:.9f}", f"{lat:.9f}", f"{float(z[r, c]):.3f}"])
print(f"{n} pontos em {out}")
