// Gerado por scripts/legends-from-json.mjs a partir de legendas.json (render-relief-rasters.py). Não editar à mão.
import type { LegendConfig } from "./types";

export const andrelandiaLegends = {
  "mdt": {
    "type": "gradient",
    "title": "MDT · cota do terreno",
    "unit": "m",
    "min": 1068,
    "max": 1149,
    "decimalPlaces": 0,
    "tickValues": [
      1068,
      1080,
      1100,
      1120,
      1149
    ],
    "clampedBelow": true,
    "clampedAbove": true,
    "gradientStops": [
      {
        "position": 0,
        "color": "#0001e0"
      },
      {
        "position": 10.4,
        "color": "#0073e4"
      },
      {
        "position": 21.1,
        "color": "#00d6bb"
      },
      {
        "position": 32,
        "color": "#00da47"
      },
      {
        "position": 42.7,
        "color": "#27d200"
      },
      {
        "position": 53.6,
        "color": "#9bd400"
      },
      {
        "position": 64.4,
        "color": "#dab700"
      },
      {
        "position": 75.1,
        "color": "#db7a00"
      },
      {
        "position": 86,
        "color": "#d84000"
      },
      {
        "position": 96.7,
        "color": "#e00b00"
      },
      {
        "position": 100,
        "color": "#da0000"
      }
    ],
    "note": "Cota sobre o elipsoide (SIRGAS 2000), de 1.050,3 a 1.152,9 m na moldura do levantamento. Cores esticadas entre os percentis 2 e 98."
  },
  "mds": {
    "type": "gradient",
    "title": "MDS · cota da superfície",
    "unit": "m",
    "min": 1074,
    "max": 1149,
    "decimalPlaces": 0,
    "tickValues": [
      1074,
      1100,
      1120,
      1149
    ],
    "clampedBelow": true,
    "clampedAbove": true,
    "gradientStops": [
      {
        "position": 0,
        "color": "#0001e0"
      },
      {
        "position": 10.4,
        "color": "#0073e4"
      },
      {
        "position": 21.1,
        "color": "#00d6bb"
      },
      {
        "position": 32,
        "color": "#00da47"
      },
      {
        "position": 42.7,
        "color": "#27d200"
      },
      {
        "position": 53.6,
        "color": "#9bd400"
      },
      {
        "position": 64.4,
        "color": "#dab700"
      },
      {
        "position": 75.1,
        "color": "#db7a00"
      },
      {
        "position": 86,
        "color": "#d84000"
      },
      {
        "position": 96.7,
        "color": "#e00b00"
      },
      {
        "position": 100,
        "color": "#da0000"
      }
    ],
    "note": "Cota sobre o elipsoide (SIRGAS 2000), de 1.049,8 a 1.154,6 m na moldura do levantamento. Cores esticadas entre os percentis 2 e 98."
  },
  "declividade": {
    "type": "classes",
    "title": "Declividade",
    "items": [
      {
        "label": "Plano",
        "detail": "(0–3%)",
        "color": "#1a7a3c",
        "value": "0,4 ha · 0,9%"
      },
      {
        "label": "Suave ondulado",
        "detail": "(3–8%)",
        "color": "#5cb85c",
        "value": "5,4 ha · 11,8%"
      },
      {
        "label": "Ondulado",
        "detail": "(8–20%)",
        "color": "#d6e03c",
        "value": "20,6 ha · 45,2%"
      },
      {
        "label": "Forte ondulado",
        "detail": "(20–45%)",
        "color": "#f7a823",
        "value": "17,2 ha · 37,7%"
      },
      {
        "label": "Montanhoso",
        "detail": "(45–75%)",
        "color": "#e0452b",
        "value": "1,8 ha · 4,0%"
      },
      {
        "label": "Escarpado",
        "detail": "(acima de 75%)",
        "color": "#8b1a1a",
        "value": "0,2 ha · 0,4%"
      }
    ],
    "note": "Classes da Embrapa, sobre o MDT de 1 m. Áreas dentro da moldura do levantamento."
  },
  "orientacao": {
    "type": "classes",
    "title": "Orientação das vertentes",
    "items": [
      {
        "label": "Face N",
        "color": "#d7301f",
        "value": "6,5 ha · 14,2%"
      },
      {
        "label": "Face NE",
        "color": "#f28e2b",
        "value": "5,9 ha · 12,8%"
      },
      {
        "label": "Face L",
        "color": "#edc948",
        "value": "5,7 ha · 12,4%"
      },
      {
        "label": "Face SE",
        "color": "#8cc63f",
        "value": "2,3 ha · 4,9%"
      },
      {
        "label": "Face S",
        "color": "#2ca58d",
        "value": "3,1 ha · 6,7%"
      },
      {
        "label": "Face SO",
        "color": "#3a8fd6",
        "value": "2,4 ha · 5,3%"
      },
      {
        "label": "Face O",
        "color": "#5b5bd6",
        "value": "13,4 ha · 29,3%"
      },
      {
        "label": "Face NO",
        "color": "#b45ac9",
        "value": "6,1 ha · 13,4%"
      },
      {
        "label": "Plano*",
        "color": "#bdbdbd",
        "value": "0,4 ha · 0,9%"
      }
    ],
    "note": "*Plano: declividade abaixo de 3%, onde a direção não tem sentido. Sentido em que a água desce, sobre o MDT de 1 m. Áreas dentro da moldura do levantamento."
  },
  "ndvi": {
    "type": "gradient",
    "title": "NDVI · vigor da vegetação",
    "min": 0.2,
    "max": 0.87,
    "decimalPlaces": 2,
    "tickValues": [
      0.2,
      0.4,
      0.6,
      0.87
    ],
    "clampedBelow": true,
    "clampedAbove": true,
    "gradientStops": [
      {
        "position": 0,
        "color": "#d73027"
      },
      {
        "position": 20,
        "color": "#f46d43"
      },
      {
        "position": 40,
        "color": "#fde08b"
      },
      {
        "position": 60,
        "color": "#d9ef8b"
      },
      {
        "position": 80,
        "color": "#66bd63"
      },
      {
        "position": 100,
        "color": "#006837"
      }
    ],
    "note": "(NIR − Red) / (NIR + Red) do voo multiespectral, de -0,15 a 0,95 na moldura do levantamento (mediana 0,46). Cores esticadas entre os percentis 2 e 98."
  }
} satisfies Record<string, LegendConfig>;
