// Thematic data and transport format are separate: several themes share a loader.
export type LayerKind =
  | "raster"
  | "vector"
  | "basemap"
  | "orthomosaic"
  | "dtm"
  | "dsm"
  | "slope"
  | "solar-orientation"
  | "ndvi"
  | "multispectral"
  | "property-boundary"
  | "drainage"
  | "contours"
  | "3d-tiles";

// Geographic rectangles use longitude/latitude degrees.
export type GeographicBounds = [west: number, south: number, east: number, north: number];

export type LayerSource =
  | { format: "3d-tiles"; source?: "url"; url: string; clipping?: ModelClippingConfig; heightOffsetMeters?: number; terrainCutout?: boolean }
  | { format: "3d-tiles"; source: "ion"; assetId: number; tokenEnv?: string; clipping?: ModelClippingConfig; heightOffsetMeters?: number; terrainCutout?: boolean }
  // Imagery tiled by Cesium ion from an uploaded GeoTIFF (orthomosaic, thematic rasters).
  | { format: "ion-imagery"; assetId: number; tokenEnv?: string }
  | {
    format: "ion-world-imagery";
    fallback: { url: string; credit: string; maximumLevel: number };
  }
  | {
    format: "xyz" | "tms";
    url: string;
    credit: string;
    // Imagery tile zoom levels, independent of camera height/navigation limits.
    minimumLevel?: number;
    maximumLevel?: number;
    bounds?: GeographicBounds;
    tileWidth?: number;
    tileHeight?: number;
    // Compatibility option; confirmed per-tile 404/410 gaps are always recoverable.
    allowMissingTiles?: boolean;
  }
  | {
    format: "geojson";
    url: string;
    /** Cesium ion GeoJSON asset; when set it replaces url (url stays as the label for logs). */
    ionAssetId?: number;
    autoZoom?: boolean;
    popup?: VectorPopupConfig;
    ignoreAltitude?: boolean;
    uniqueFeatureIds?: boolean;
    style?: {
      stroke: string;
      strokeWidth: number;
      outline?: { property: string; width: number; colors: string[]; fallbackColor?: string };
      polygonOutline?: boolean;
      palette?: { property: string; colors: string[] };
      classification?: {
        property: string;
        classes: Record<string, { fill?: string; fillOpacity?: number; stroke?: string; strokeWidth?: number; zIndex?: number }>;
      };
      fill?: string;
      fillOpacity?: number;
      clampToGround?: boolean;
      zIndex?: number;
    };
  };

export interface ProjectLayerConfig {
  id: string;
  name: string;
  description: string;
  kind: LayerKind;
  source: LayerSource;
  defaultVisible: boolean;
  opacityControl?: boolean;
  /** Also drape this raster over every loaded 3D Tiles model (tileset.imageryLayers). */
  drapeOnModels?: boolean;
  group?: "basemap" | "model" | "raster" | "vector" | "macro";
  subsection?: string;
  lazy?: boolean;
  optional?: boolean;
  legendMode?: "embedded" | "external" | "none";
  legend?: LegendConfig;
}

export interface VectorPopupConfig {
  // Perimeter targets only the existing polygon boundary polylines, never the fill.
  hitTarget?: "perimeter";
  title?: string;
  titleProperty?: string;
  titlePrefix?: string;
  titleSuffix?: string;
  fields: {
    property: string;
    label?: string;
    section?: string;
    unit?: "m" | "km" | "ha" | "km²";
    ratioTo?: string;
    valueLabels?: Record<string, string>;
    prefix?: string;
    suffix?: string;
    decimals?: number;
    format?: "integer" | "decimal";
    numberFormat?: { locale: string; decimalPlaces: number };
  }[];
}

// Geographic polygon vertices in longitude/latitude degrees, without a repeated closing vertex.
export interface ModelClippingConfig {
  enabled?: boolean;
  inverse: boolean;
  positions: [longitude: number, latitude: number][];
}

// Position and orientation angles are degrees; height is meters above the ellipsoid.
export interface CameraConfig {
  longitude: number;
  latitude: number;
  height: number;
  heading: number;
  pitch: number;
  roll: number;
}

export interface SurveyInfo {
  title: string;
  fields: { label: string; value: string }[];
  quality: string[];
}

export interface ProjectConfig {
  id: string;
  name: string;
  location: string;
  bounds: GeographicBounds;
  initialCamera?: CameraConfig;
  layers: ProjectLayerConfig[];
  survey?: SurveyInfo;
  developmentTools?: { modelAlignment?: boolean; cameraCapture?: boolean };
  terrain?: ProjectTerrainConfig;
}

export type TerrainSource = "survey" | "world";

// Survey terrain: the UAV DTM tiled by Cesium ion into quantized-mesh, merged with
// Cesium World Terrain outside the survey. Heights are meters above the WGS84 ellipsoid.
export interface ProjectTerrainConfig {
  defaultSource: TerrainSource;
  survey: {
    assetId: number;
    name: string;
    description: string;
    // Optional VITE_* env name of a token restricted to this asset; otherwise the viewer token.
    tokenEnv?: string;
  };
}

export type LayerStatus = "idle" | "loading" | "ready" | "fallback" | "error";

export type LegendConfig = GradientLegendConfig | ImageLegendConfig | ClassesLegendConfig;

// Raster formats whose ImageryLayer starts hidden and accepts opacity.
export function isRasterSource(source: LayerSource): boolean {
  return source.format === "tms" || source.format === "xyz" || source.format === "ion-imagery";
}

// Discrete classes drawn as UI swatches (slope classes, aspect faces), with optional area per class.
export interface ClassesLegendConfig {
  type: "classes";
  title: string;
  items: { label: string; detail?: string; color: string; value?: string }[];
  note?: string;
}

export interface ImageLegendConfig {
  type: "image";
  title: string;
  imageUrl: string;
  imageAlt: string;
}

export interface GradientLegendConfig {
  type?: "gradient";
  title: string;
  min: number;
  max: number;
  tickValues: number[];
  decimalPlaces?: number;
  unit?: string;
  // The colour ramp is stretched between min and max: values outside take the end colours.
  clampedBelow?: boolean;
  clampedAbove?: boolean;
  note?: string;
  // Percentage positions run from the minimum (bottom) to maximum (top).
  gradientStops: { position: number; color: string }[];
}
