import { localBuildingProfiles, localCampusOffices, localGpsCalibrationPoints } from '../data/campus-catalog';
import { campusGraph } from '../data/campus-graph';
import type {
  BuildingProfile,
  CampusDataset,
  CampusEdge,
  CampusLoadResult,
  CampusNode,
  CampusOffice,
  GpsCalibrationPoint,
} from '../types/map';
import {
  supabase,
  type BuildingProfileRow,
  type CampusEdgeRow,
  type CampusNodeRow,
  type CampusOfficeRow,
  type GpsCalibrationPointRow,
} from './supabase';

const SNAPSHOT_KEY = 'itsce_campus_snapshot_v1';
const SNAPSHOT_VERSION = 1;

interface CampusSnapshot {
  version: number;
  savedAt: string;
  data: CampusDataset;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const toNumber = (v: number | string): number => (typeof v === 'number' ? v : Number.parseFloat(v));

function mapNode(row: CampusNodeRow): CampusNode | null {
  const x = toNumber(row.x);
  const y = toNumber(row.y);
  if (!row.id || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const node: CampusNode = {
    id: row.id,
    x,
    y,
    tipo: row.tipo === 'edificio' ? 'edificio' : 'cruce',
    nombre: row.nombre ?? '',
  };
  if (row.codigo) node.codigo = row.codigo;
  if (row.terminal) node.terminal = true;
  return node;
}

function mapEdge(row: CampusEdgeRow, validIds: ReadonlySet<string>): CampusEdge | null {
  if (!validIds.has(row.from_node) || !validIds.has(row.to_node) || row.from_node === row.to_node) return null;
  const edge: CampusEdge = {
    from: row.from_node,
    to: row.to_node,
    bidireccional: row.bidireccional,
  };
  if (row.peso !== null) {
    const peso = toNumber(row.peso);
    if (Number.isFinite(peso) && peso >= 0) edge.peso = peso;
  }
  return edge;
}

function mapProfile(row: BuildingProfileRow): BuildingProfile {
  return {
    nodeId: row.node_id,
    descripcion: row.descripcion,
    horario: row.horario,
    responsable: row.responsable,
    imagenUrl: row.imagen_url,
    tags: Array.isArray(row.tags) ? row.tags : [],
    updatedAt: row.updated_at,
  };
}

function mapOffice(row: CampusOfficeRow): CampusOffice {
  return {
    id: row.id,
    nodeId: row.node_id,
    nombre: row.nombre,
    pisoOUbicacion: row.piso_o_ubicacion,
    horario: row.horario,
    tramites: Array.isArray(row.tramites) ? row.tramites : [],
    keywords: Array.isArray(row.keywords) ? row.keywords : [],
    activa: row.activa,
    updatedAt: row.updated_at,
  };
}

function mapGpsPoint(row: GpsCalibrationPointRow): GpsCalibrationPoint | null {
  const canvasX = toNumber(row.canvas_x);
  const canvasY = toNumber(row.canvas_y);
  if (!Number.isFinite(row.lat) || !Number.isFinite(row.lng) || !Number.isFinite(canvasX) || !Number.isFinite(canvasY)) {
    return null;
  }
  return {
    id: row.id,
    etiqueta: row.etiqueta,
    lat: row.lat,
    lng: row.lng,
    canvasX,
    canvasY,
    activo: row.activo,
  };
}

function isValidNode(v: unknown): v is CampusNode {
  return (
    isRecord(v) &&
    typeof v.id === 'string' &&
    v.id.length > 0 &&
    typeof v.x === 'number' &&
    Number.isFinite(v.x) &&
    typeof v.y === 'number' &&
    Number.isFinite(v.y) &&
    (v.tipo === 'edificio' || v.tipo === 'cruce') &&
    typeof v.nombre === 'string'
  );
}

function isValidEdge(v: unknown): v is CampusEdge {
  return (
    isRecord(v) &&
    typeof v.from === 'string' &&
    typeof v.to === 'string' &&
    typeof v.bidireccional === 'boolean'
  );
}

function isValidDataset(v: unknown): v is CampusDataset {
  if (!isRecord(v) || !isRecord(v.graph)) return false;
  const { nodes, edges } = v.graph;
  if (!Array.isArray(nodes) || nodes.length === 0 || !nodes.every(isValidNode)) return false;
  if (!Array.isArray(edges) || !edges.every(isValidEdge)) return false;
  return Array.isArray(v.profiles) && Array.isArray(v.offices) && Array.isArray(v.gpsCalibrationPoints);
}

function saveSnapshot(data: CampusDataset): void {
  try {
    const snapshot: CampusSnapshot = {
      version: SNAPSHOT_VERSION,
      savedAt: new Date().toISOString(),
      data,
    };
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    // Modo privado o cuota excedida: la app continúa sin bloquearse
  }
}

function readSnapshot(): CampusDataset | null {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== SNAPSHOT_VERSION || !isValidDataset(parsed.data)) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

async function fetchFromSupabase(): Promise<CampusDataset | null> {
  if (!supabase) return null;
  try {
    const [nodesRes, edgesRes, profilesRes, officesRes, gpsRes] = await Promise.all([
      supabase.from('campus_nodes').select('id, x, y, tipo, nombre, codigo, terminal, updated_at'),
      supabase.from('campus_edges').select('id, from_node, to_node, peso, bidireccional, activa').eq('activa', true),
      supabase.from('building_profiles').select('node_id, descripcion, horario, responsable, imagen_url, tags, updated_at'),
      supabase
        .from('campus_offices')
        .select('id, node_id, nombre, piso_o_ubicacion, horario, tramites, keywords, activa, updated_at')
        .eq('activa', true),
      supabase.from('gps_calibration_points').select('id, etiqueta, lat, lng, canvas_x, canvas_y, activo').eq('activo', true),
    ]);

    if (nodesRes.error || edgesRes.error || profilesRes.error || officesRes.error || gpsRes.error) return null;

    const nodes = (nodesRes.data ?? []).map(mapNode).filter((n): n is CampusNode => n !== null);
    if (nodes.length === 0) return null;

    const validIds = new Set(nodes.map((n) => n.id));
    const edges = (edgesRes.data ?? []).map((row) => mapEdge(row, validIds)).filter((e): e is CampusEdge => e !== null);
    const profiles = (profilesRes.data ?? []).map(mapProfile);
    const offices = (officesRes.data ?? []).map(mapOffice);
    const gpsCalibrationPoints = (gpsRes.data ?? [])
      .map(mapGpsPoint)
      .filter((p): p is GpsCalibrationPoint => p !== null);

    return {
      graph: { nodes, edges },
      profiles,
      offices,
      gpsCalibrationPoints,
    };
  } catch {
    return null;
  }
}

/** Construye el dataset estático local (fallback inmediato y sin red). */
export function buildLocalDataset(): CampusDataset {
  return {
    graph: {
      nodes: campusGraph.nodes.map((n) => ({ ...n })),
      edges: campusGraph.edges.map((e) => ({ ...e })),
    },
    profiles: localBuildingProfiles.map((p) => ({ ...p, tags: [...p.tags] })),
    offices: localCampusOffices.map((o) => ({ ...o, tramites: [...o.tramites], keywords: [...o.keywords] })),
    gpsCalibrationPoints: localGpsCalibrationPoints.map((g) => ({ ...g })),
  };
}

/**
 * Estrategia híbrida resiliente (Network -> localStorage Cache -> Local Static Dataset).
 * Nunca lanza excepciones al consumidor.
 */
export async function loadCampusData(): Promise<CampusLoadResult> {
  const remote = await fetchFromSupabase();
  if (remote) {
    saveSnapshot(remote);
    return { data: remote, source: 'supabase' };
  }

  const cached = readSnapshot();
  if (cached) {
    return { data: cached, source: 'cache' };
  }

  return { data: buildLocalDataset(), source: 'local' };
}

function invalidateCache(): void {
  try {
    localStorage.removeItem(SNAPSHOT_KEY);
  } catch {
    // Modo privado o almacenamiento no disponible
  }
}

export const CampusRepository = {
  loadCampusData,
  buildLocalDataset,
  invalidateCache,
} as const;
