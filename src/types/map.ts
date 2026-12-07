export type NodeTipo = 'edificio' | 'cruce';
export type GraphNodeCreateTipo = 'edificio' | 'cruce' | 'acceso';

export interface Point {
  x: number;
  y: number;
}

export interface CampusNode {
  id: string;
  /** Píxeles sobre mapa.webp (espacio de mundo) */
  x: number;
  y: number;
  tipo: NodeTipo;
  /** Vacío para cruces */
  nombre: string;
  codigo?: string;
  descripcion?: string;
  areas?: string[];
  /** Cruce de grado 1 verificado como terminal legítimo */
  terminal?: boolean;
}

export interface CampusEdge {
  id?: string;
  from: string;
  to: string;
  /** Peso en píxeles; si falta se calcula como distancia euclidiana */
  peso?: number;
  bidireccional: boolean;
}

export interface CampusGraph {
  nodes: CampusNode[];
  edges: CampusEdge[];
}

/** Rectángulo en coordenadas de mundo (píxeles del plano). */
export interface WorldRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PathResult {
  camino: string[];
  /** Longitud total en píxeles de mundo */
  total: number;
}

export interface RouteMetrics {
  pixels: number;
  meters: number;
  seconds: number;
  /** Minutos redondeados (mínimo 1 si la ruta no es vacía) */
  minutes: number;
}

export interface Route extends PathResult {
  /** 0 = ruta principal; 1..K-1 = alternativas */
  rank: number;
  metrics: RouteMetrics;
}

/** Posición GPS ya proyectada al espacio del plano. */
export interface GpsFix {
  x: number;
  y: number;
  /** Radio de precisión en píxeles de mundo */
  accuracyPx?: number;
  /** Radio de precisión original en metros */
  accuracyMeters?: number;
  /** Rumbo en grados (0 = norte, sentido horario) */
  heading?: number | null;
  /** Indica si la coordenada proyectada cae dentro de la geocerca del campus */
  isInsideCampus: boolean;
  /** Indica si la posición proviene del modo simulación */
  simulated?: boolean;
}

export type GpsStatus = 'idle' | 'searching' | 'active' | 'outside' | 'uncalibrated' | 'error';

export type GpsErrorCode =
  | 'PERMISSION_DENIED'
  | 'POSITION_UNAVAILABLE'
  | 'TIMEOUT'
  | 'UNSUPPORTED'
  | 'UNCALIBRATED';

export interface GpsError {
  readonly code: GpsErrorCode;
  readonly message: string;
}

export interface GpsProjection {
  readonly x: number;
  readonly y: number;
  readonly isInsideCampus: boolean;
}

export interface EdgeProjection {
  readonly from: string;
  readonly to: string;
  readonly projected: Point;
  readonly distanceMeters: number;
  readonly entryNodeId: string;
}

export interface GraphAnchor {
  readonly nearestNodeId: string;
  readonly nearestNodeDistanceMeters: number;
  readonly nearestEdge: EdgeProjection | null;
  readonly routingNodeId: string;
  readonly routingDistanceMeters: number;
}

/** Ficha técnica descriptiva de un edificio o área del campus. */
export interface BuildingProfile {
  nodeId: string;
  descripcion: string;
  horario: string;
  responsable: string | null;
  imagenUrl: string | null;
  tags: string[];
  updatedAt?: string;
}

/** Oficina o ventanilla reubicable mediante su `nodeId`. */
export interface CampusOffice {
  id: string;
  nodeId: string | null;
  nombre: string;
  pisoOUbicacion: string | null;
  horario: string | null;
  tramites: string[];
  keywords: string[];
  activa: boolean;
  updatedAt?: string;
}

/** Punto de control que vincula coordenadas WGS84 (lat, lng) con píxeles del plano. */
export interface GpsCalibrationPoint {
  id: string;
  etiqueta: string;
  lat: number;
  lng: number;
  canvasX: number;
  canvasY: number;
  activo: boolean;
}

/** Configuración espacial e institucional de un plantel (tenant). */
export interface CampusConfig {
  id: string;
  slug: string;
  nombre: string;
  nombreCorto: string;
  planoUrl: string;
  boundsWidth: number;
  boundsHeight: number;
  metersPerPixel: number;
  centerLat?: number | null;
  centerLng?: number | null;
  activo: boolean;
}

/** Conjunto completo de datos espaciales y catálogo del campus. */
export interface CampusDataset {
  campus: CampusConfig;
  availableCampuses: CampusConfig[];
  graph: CampusGraph;
  profiles: BuildingProfile[];
  offices: CampusOffice[];
  gpsCalibrationPoints: GpsCalibrationPoint[];
}

export type CampusDataSource = 'supabase' | 'cache' | 'local';

export interface CampusLoadResult {
  data: CampusDataset;
  source: CampusDataSource;
}

export type ManeuverType =
  | 'depart'
  | 'straight'
  | 'slight-left'
  | 'slight-right'
  | 'left'
  | 'right'
  | 'u-turn'
  | 'arrive';

export interface NavigationStep {
  readonly index: number;
  readonly maneuver: ManeuverType;
  readonly instruction: string;
  readonly distanceMeters: number;
  readonly displayDistanceMeters: number;
  readonly point: Point;
  readonly nodeIndex: number;
  readonly cumulativeDistanceMeters: number;
  readonly outgoingAngleRad: number;
  readonly landmark?: string;
}

export interface NavigationProgress {
  readonly activeStepIndex: number;
  readonly activeStep: NavigationStep;
  readonly nextManeuverStep: NavigationStep | null;
  readonly distanceToNextManeuverMeters: number;
  readonly remainingDistanceMeters: number;
  readonly remainingMinutes: number;
  readonly crossTrackErrorMeters: number;
  readonly projectedPoint: Point;
  readonly traversedPath: readonly Point[];
  readonly remainingPath: readonly Point[];
  readonly arrived: boolean;
  readonly offRoute: boolean;
}
