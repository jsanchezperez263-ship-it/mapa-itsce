import { MAP_WORLD_SIZE, METERS_PER_PIXEL } from '../config';
import type {
  CampusGraph,
  CampusNode,
  EdgeProjection,
  GpsCalibrationPoint,
  GpsProjection,
  GraphAnchor,
} from '../types/map';

const EARTH_RADIUS_M = 6371000;
const DEG_TO_RAD = Math.PI / 180;
const DEFAULT_CAMPUS_MARGIN_PX = 120;
const PIVOT_EPSILON = 1e-9;

export interface AffineCoefficients {
  readonly a1: number;
  readonly a2: number;
  readonly a3: number;
  readonly b1: number;
  readonly b2: number;
  readonly b3: number;
}

export interface GeoBounds {
  readonly width: number;
  readonly height: number;
  readonly marginPx?: number;
}

export interface GeoTransformOptions {
  readonly metersPerPixel?: number;
  readonly bounds?: GeoBounds;
}

export interface GeoTransform {
  readonly coefficients: AffineCoefficients;
  readonly rmsErrorPx: number;
  readonly rmsErrorMeters: number;
  readonly controlPointCount: number;
  projectLatLngToCanvas(lat: number, lng: number): GpsProjection;
}

const DEFAULT_BOUNDS: GeoBounds = {
  width: MAP_WORLD_SIZE.width,
  height: MAP_WORLD_SIZE.height,
  marginPx: DEFAULT_CAMPUS_MARGIN_PX,
};

/** Valida si un punto (x, y) en coordenadas de mundo cae dentro de la geocerca del campus. */
export function isInsideBounds(x: number, y: number, bounds: GeoBounds = DEFAULT_BOUNDS): boolean {
  const margin = bounds.marginPx ?? DEFAULT_CAMPUS_MARGIN_PX;
  return (
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    x >= -margin &&
    x <= bounds.width + margin &&
    y >= -margin &&
    y <= bounds.height + margin
  );
}

/** Resuelve un sistema lineal 3x3 A * x = b mediante eliminación gaussiana con pivoteo parcial. */
function solve3x3(
  A: readonly [number[], number[], number[]],
  b: readonly [number, number, number],
): [number, number, number] | null {
  const m: [number[], number[], number[]] = [
    [A[0][0] ?? 0, A[0][1] ?? 0, A[0][2] ?? 0, b[0]],
    [A[1][0] ?? 0, A[1][1] ?? 0, A[1][2] ?? 0, b[1]],
    [A[2][0] ?? 0, A[2][1] ?? 0, A[2][2] ?? 0, b[2]],
  ];

  for (let col = 0; col < 3; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(m[col]?.[col] ?? 0);
    for (let row = col + 1; row < 3; row++) {
      const val = Math.abs(m[row]?.[col] ?? 0);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = row;
      }
    }
    if (maxAbs < PIVOT_EPSILON) return null;

    if (pivotRow !== col) {
      const tmp = m[col] as number[];
      m[col] = m[pivotRow] as number[];
      m[pivotRow] = tmp;
    }

    const pivotVec = m[col] as number[];
    const pivot = pivotVec[col] ?? 0;
    for (let row = col + 1; row < 3; row++) {
      const rowVec = m[row] as number[];
      const factor = (rowVec[col] ?? 0) / pivot;
      if (factor === 0) continue;
      for (let k = col; k < 4; k++) {
        rowVec[k] = (rowVec[k] ?? 0) - factor * (pivotVec[k] ?? 0);
      }
    }
  }

  const x2 = (m[2][3] ?? 0) / (m[2][2] ?? 1);
  const x1 = ((m[1][3] ?? 0) - (m[1][2] ?? 0) * x2) / (m[1][1] ?? 1);
  const x0 = ((m[0][3] ?? 0) - (m[0][1] ?? 0) * x1 - (m[0][2] ?? 0) * x2) / (m[0][0] ?? 1);

  if (!Number.isFinite(x0) || !Number.isFinite(x1) || !Number.isFinite(x2)) return null;
  return [x0, x1, x2];
}

/**
 * Ajusta una transformación afín 2D por mínimos cuadrados a partir de N >= 3 puntos activos.
 * Usa proyección equirectangular local centrada en el promedio (lat0, lng0) para evitar distorsión métrica.
 */
export function fitAffineTransform(
  points: readonly GpsCalibrationPoint[],
  options: GeoTransformOptions = {},
): GeoTransform | null {
  const active = points.filter(
    (p) =>
      p.activo &&
      Number.isFinite(p.lat) &&
      Number.isFinite(p.lng) &&
      Number.isFinite(p.canvasX) &&
      Number.isFinite(p.canvasY),
  );
  const n = active.length;
  if (n < 3) return null;

  const metersPerPixel = options.metersPerPixel ?? METERS_PER_PIXEL;
  const bounds = options.bounds ?? DEFAULT_BOUNDS;

  let sumLat = 0;
  let sumLng = 0;
  for (const p of active) {
    sumLat += p.lat;
    sumLng += p.lng;
  }
  const lat0 = sumLat / n;
  const lng0 = sumLng / n;
  const cosLat0 = Math.cos(lat0 * DEG_TO_RAD);

  const projectLocal = (lat: number, lng: number): { u: number; v: number } => ({
    u: (lng - lng0) * DEG_TO_RAD * EARTH_RADIUS_M * cosLat0,
    v: (lat - lat0) * DEG_TO_RAD * EARTH_RADIUS_M,
  });

  // Matriz normal M^T * M (3x3 simétrica) y vectores M^T * x, M^T * y
  let sUU = 0;
  let sUV = 0;
  let sU = 0;
  let sVV = 0;
  let sV = 0;
  let sUX = 0;
  let sVX = 0;
  let sX = 0;
  let sUY = 0;
  let sVY = 0;
  let sY = 0;

  const locals = active.map((p) => {
    const { u, v } = projectLocal(p.lat, p.lng);
    sUU += u * u;
    sUV += u * v;
    sU += u;
    sVV += v * v;
    sV += v;
    sUX += u * p.canvasX;
    sVX += v * p.canvasX;
    sX += p.canvasX;
    sUY += u * p.canvasY;
    sVY += v * p.canvasY;
    sY += p.canvasY;
    return { u, v, x: p.canvasX, y: p.canvasY };
  });

  const normalMatrix: [number[], number[], number[]] = [
    [sUU, sUV, sU],
    [sUV, sVV, sV],
    [sU, sV, n],
  ];

  const solX = solve3x3(normalMatrix, [sUX, sVX, sX]);
  const solY = solve3x3(normalMatrix, [sUY, sVY, sY]);
  if (!solX || !solY) return null;

  const coefficients: AffineCoefficients = {
    a1: solX[0],
    a2: solX[1],
    a3: solX[2],
    b1: solY[0],
    b2: solY[1],
    b3: solY[2],
  };

  let sumSq = 0;
  for (const item of locals) {
    const px = coefficients.a1 * item.u + coefficients.a2 * item.v + coefficients.a3;
    const py = coefficients.b1 * item.u + coefficients.b2 * item.v + coefficients.b3;
    const dx = px - item.x;
    const dy = py - item.y;
    sumSq += dx * dx + dy * dy;
  }

  const rmsErrorPx = Math.sqrt(sumSq / n);
  const rmsErrorMeters = rmsErrorPx * metersPerPixel;

  return {
    coefficients,
    rmsErrorPx,
    rmsErrorMeters,
    controlPointCount: n,
    projectLatLngToCanvas(lat: number, lng: number): GpsProjection {
      const { u, v } = projectLocal(lat, lng);
      const x = coefficients.a1 * u + coefficients.a2 * v + coefficients.a3;
      const y = coefficients.b1 * u + coefficients.b2 * v + coefficients.b3;
      return {
        x,
        y,
        isInsideCampus: isInsideBounds(x, y, bounds),
      };
    },
  };
}

/**
 * Encuentra el nodo más cercano del grafo y la proyección ortogonal sobre la arista más próxima.
 * Permite anclar `"Mi ubicación actual"` al grafo para iniciar rutas con Dijkstra.
 */
export function findNearestGraphAnchor(
  x: number,
  y: number,
  graph: CampusGraph,
  metersPerPixel: number = METERS_PER_PIXEL,
): GraphAnchor | null {
  if (graph.nodes.length === 0) return null;

  const byId = new Map<string, CampusNode>();
  let nearestNode: CampusNode | null = null;
  let nearestNodeDistPx = Infinity;

  for (const node of graph.nodes) {
    byId.set(node.id, node);
    const d = Math.hypot(node.x - x, node.y - y);
    if (d < nearestNodeDistPx) {
      nearestNodeDistPx = d;
      nearestNode = node;
    }
  }

  if (!nearestNode) return null;

  let nearestEdge: EdgeProjection | null = null;
  let bestEdgeDistPx = Infinity;

  for (const edge of graph.edges) {
    const a = byId.get(edge.from);
    const b = byId.get(edge.to);
    if (!a || !b) continue;

    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const lenSq = abx * abx + aby * aby;
    const t = lenSq > 0 ? Math.max(0, Math.min(1, ((x - a.x) * abx + (y - a.y) * aby) / lenSq)) : 0;
    const projX = a.x + t * abx;
    const projY = a.y + t * aby;
    const distPx = Math.hypot(x - projX, y - projY);

    if (distPx < bestEdgeDistPx) {
      bestEdgeDistPx = distPx;
      const distA = Math.hypot(x - a.x, y - a.y);
      const distB = Math.hypot(x - b.x, y - b.y);
      const entryNodeId = !edge.bidireccional ? edge.to : distA <= distB ? edge.from : edge.to;

      nearestEdge = {
        from: edge.from,
        to: edge.to,
        projected: { x: projX, y: projY },
        distanceMeters: distPx * metersPerPixel,
        entryNodeId,
      };
    }
  }

  const nearestNodeDistanceMeters = nearestNodeDistPx * metersPerPixel;
  return {
    nearestNodeId: nearestNode.id,
    nearestNodeDistanceMeters,
    nearestEdge,
    routingNodeId: nearestNode.id,
    routingDistanceMeters: nearestNodeDistanceMeters,
  };
}
