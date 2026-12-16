"""Limpa e simplifica os vetores do levantamento por drone (Global Mapper, a partir do MDT) para servir pelo Cesium ion.

Uso (Python do QGIS, com shapely >= 2.1):
  python-qgis-ltr.bat scripts/clean-survey-vectors.py <pasta_com_os_geojson_publicados> <pasta_saida>

Entradas (os arquivos publicados em outubro): area_imovel, curvas_3m (intervalo de 2 m), rede_drenagem_geojson,
microbacias_drone. Só lê. Em EPSG:31983 (metros):
  microbacias  vértices alinhados a 1 cm (a cobertura fica válida) e simplificação de cobertura (Visvalingam,
               0,5 m), que mantém a borda compartilhada entre bacias vizinhas, sem buraco nem sobreposição
  drenagem     Douglas-Peucker 0,3 m por trecho (pontas preservadas: a rede continua conectada)
  curvas       Douglas-Peucker 0,25 m
  área         sem simplificação
Todas: atributos de área, perímetro e cota passam de texto ("2.47 ha") a número; saída em GeoJSON RFC 7946
(WGS84, lon/lat) com 7 casas decimais (cerca de 1 cm).
"""
import json, os, re, sys
import shapely
from osgeo import ogr, osr

src_dir, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)

wgs = osr.SpatialReference(); wgs.ImportFromEPSG(4326); wgs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
utm = osr.SpatialReference(); utm.ImportFromEPSG(31983)
to_utm, to_wgs = osr.CoordinateTransformation(wgs, utm), osr.CoordinateTransformation(utm, wgs)


def ler(nome):
    g = json.load(open(os.path.join(src_dir, nome), encoding="utf-8"))
    geoms = []
    for f in g["features"]:
        o = ogr.CreateGeometryFromJson(json.dumps(f["geometry"])); o.Transform(to_utm)
        geoms.append(shapely.from_wkb(bytes(o.ExportToWkb())))
    return [f["properties"] for f in g["features"]], geoms


def numero(v):
    if isinstance(v, str):
        m = re.fullmatch(r"\s*(-?[\d.]+)\s*(ha|km|m)?\s*", v)
        if m:
            return float(m.group(1))
    return v


def arredonda(c):
    return [round(c[0], 7), round(c[1], 7)] if isinstance(c[0], (int, float)) else [arredonda(x) for x in c]


def gravar(nome, props, geoms):
    feats = []
    for p, g in zip(props, geoms):
        o = ogr.CreateGeometryFromWkb(shapely.to_wkb(g)); o.AssignSpatialReference(utm); o.Transform(to_wgs)
        geo = json.loads(o.ExportToJson()); geo["coordinates"] = arredonda(geo["coordinates"])
        feats.append({"type": "Feature", "properties": {k: numero(v) for k, v in p.items()}, "geometry": geo})
    caminho = os.path.join(out, nome)
    with open(caminho, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": feats}, f, ensure_ascii=False, separators=(",", ":"))
    return os.path.getsize(caminho)


# Opcional: MOLDURA=<polígono GeoJSON em EPSG:31983>. Curvas, drenagem e microbacias saem recortadas por ele;
# a área do imóvel não. Atributos (área da bacia, área drenada) continuam os da feição inteira.
MOLDURA = os.environ.get("MOLDURA")
moldura = None
if MOLDURA:
    mg = json.load(open(MOLDURA, encoding="utf-8"))["features"][0]["geometry"]
    moldura = shapely.make_valid(shapely.from_geojson(json.dumps(mg)))


def recorta(props, geoms, dim):
    if moldura is None:
        return props, geoms
    saida = []
    for p, g in zip(props, geoms):
        r = shapely.intersection(g, moldura)
        partes = [x for x in getattr(r, "geoms", [r]) if not x.is_empty and x.geom_type.startswith(("Polygon", "MultiPolygon") if dim == 2 else ("LineString", "MultiLineString"))]
        if partes:
            saida.append((p, partes[0] if len(partes) == 1 else (shapely.MultiPolygon if dim == 2 else shapely.MultiLineString)(partes)))
    return [p for p, _ in saida], [g for _, g in saida]


nv = lambda gs: int(sum(shapely.get_num_coordinates(g) for g in gs))
relatorio = {}

props, geoms = ler("microbacias_drone.geojson")
alinhadas = [shapely.set_precision(g, 0.01) for g in geoms]
assert shapely.coverage_is_valid(alinhadas), "microbacias: cobertura inválida mesmo alinhada a 1 cm"
simples = list(shapely.coverage_simplify(alinhadas, 0.5))
assert shapely.coverage_is_valid(simples) and all(g.is_valid for g in simples)
props, simples = recorta(props, simples, 2)
sobra = sum(g.area for g in simples) - shapely.union_all(simples).area
relatorio["microbacias.geojson"] = {"vertices": [nv(geoms), nv(simples)], "sobreposicao_m2": round(sobra, 4),
    "max_dif_area_pct": None if moldura is not None else round(max(abs(a.area - b.area) / b.area * 100 for a, b in zip(simples, geoms)), 3),
    "feicoes": len(simples), "area_ha": round(sum(g.area for g in simples) / 1e4, 2),
    "bytes": gravar("microbacias.geojson", props, simples)}

props, geoms = ler("rede_drenagem_geojson.geojson")
simples = [shapely.simplify(g, 0.3, preserve_topology=True) for g in geoms]
props, simples = recorta(props, simples, 1)
relatorio["drenagem.geojson"] = {"vertices": [nv(geoms), nv(simples)], "bytes": gravar("drenagem.geojson", props, simples)}

props, geoms = ler("curvas_3m.geojson")
simples = [shapely.simplify(g, 0.25, preserve_topology=True) for g in geoms]
props, simples = recorta(props, simples, 1)
relatorio["curvas_2m.geojson"] = {"vertices": [nv(geoms), nv(simples)], "bytes": gravar("curvas_2m.geojson", props, simples)}

props, geoms = ler("area_imovel.geojson")
relatorio["area_imovel.geojson"] = {"vertices": [nv(geoms), nv(geoms)], "area_ha": round(geoms[0].area / 1e4, 3),
    "bytes": gravar("area_imovel.geojson", props, geoms)}

print(json.dumps(relatorio, ensure_ascii=False, indent=1))
