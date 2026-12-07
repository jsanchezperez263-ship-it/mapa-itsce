import { MAP_IMAGE_URL, MAP_WORLD_SIZE, METERS_PER_PIXEL } from '../config';
import { localBuildingProfiles, localCampusOffices, localGpsCalibrationPoints } from '../data/campus-catalog';
import { campusGraph } from '../data/campus-graph';
import { DEFAULT_CAMPUS_SLUG, resolveActiveCampusSlug, sanitizeCampusSlug } from '../lib/campus-resolver';
import type {
  BuildingProfile,
  CampusConfig,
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
  type CampusRow,
  type GpsCalibrationPointRow,
} from './supabase';

const SNAPSHOT_KEY_PREFIX = 'itsce_campus_snapshot_v2_';
const LEGACY_SNAPSHOT_KEY = 'itsce_campus_snapshot_v1';
const SNAPSHOT_VERSION = 2;

export const DEFAULT_ITSCE_CAMPUS: CampusConfig = {
  id: DEFAULT_CAMPUS_SLUG,
  slug: DEFAULT_CAMPUS_SLUG,
  nombre: 'Instituto Tecnológico Superior de Centla',
  nombreCorto: 'ITSCe',
  planoUrl: MAP_IMAGE_URL,
  boundsWidth: MAP_WORLD_SIZE.width,
  boundsHeight: MAP_WORLD_SIZE.height,
  metersPerPixel: METERS_PER_PIXEL,
  centerLat: null,
  centerLng: null,
  activo: true,
};

interface CampusSnapshot {
  version: number;
  savedAt: string;
  data: CampusDataset;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const toNumber = (v: number | string): number => (typeof v === 'number' ? v : Number.parseFloat(v));
const getSnapshotKey = (campusSlug: string): string =>
  `${SNAPSHOT_KEY_PREFIX}${sanitizeCampusSlug(campusSlug) ?? DEFAULT_CAMPUS_SLUG}`;

function mapCampus(row: Omit<CampusRow, 'created_at' | 'updated_at'>): CampusConfig {
  const boundsWidth = Number.isFinite(row.bounds_width) && row.bounds_width > 0 ? row.bounds_width : MAP_WORLD_SIZE.width;
  const boundsHeight =
    Number.isFinite(row.bounds_height) && row.bounds_height > 0 ? row.bounds_height : MAP_WORLD_SIZE.height;
  const metersPerPixel =
    Number.isFinite(row.meters_per_pixel) && row.meters_per_pixel > 0 ? row.meters_per_pixel : METERS_PER_PIXEL;
  return {
    id: row.id,
    slug: row.slug,
    nombre: row.nombre,
    nombreCorto: row.nombre_corto,
    planoUrl: row.plano_url || MAP_IMAGE_URL,
    boundsWidth,
    boundsHeight,
    metersPerPixel,
    centerLat: row.center_lat,
    centerLng: row.center_lng,
    activo: row.activo,
  };
}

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
    id: row.id,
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

function isValidCampusConfig(v: unknown): v is CampusConfig {
  return (
    isRecord(v) &&
    typeof v.id === 'string' &&
    typeof v.slug === 'string' &&
    typeof v.nombre === 'string' &&
    typeof v.nombreCorto === 'string' &&
    typeof v.planoUrl === 'string' &&
    typeof v.boundsWidth === 'number' &&
    v.boundsWidth > 0 &&
    typeof v.boundsHeight === 'number' &&
    v.boundsHeight > 0 &&
    typeof v.metersPerPixel === 'number' &&
    v.metersPerPixel > 0 &&
    typeof v.activo === 'boolean'
  );
}

function isValidDataset(v: unknown): v is CampusDataset {
  if (!isRecord(v) || !isRecord(v.graph)) return false;
  if (!isValidCampusConfig(v.campus)) return false;
  if (!Array.isArray(v.availableCampuses) || !v.availableCampuses.every(isValidCampusConfig)) return false;
  const { nodes, edges } = v.graph;
  if (!Array.isArray(nodes) || !nodes.every(isValidNode)) return false;
  if (nodes.length === 0 && v.campus.slug === DEFAULT_CAMPUS_SLUG) return false;
  if (!Array.isArray(edges) || !edges.every(isValidEdge)) return false;
  return Array.isArray(v.profiles) && Array.isArray(v.offices) && Array.isArray(v.gpsCalibrationPoints);
}

function saveSnapshot(campusSlug: string, data: CampusDataset): void {
  try {
    const snapshot: CampusSnapshot = {
      version: SNAPSHOT_VERSION,
      savedAt: new Date().toISOString(),
      data,
    };
    localStorage.setItem(getSnapshotKey(campusSlug), JSON.stringify(snapshot));
  } catch {
    // Modo privado o cuota excedida: la app continúa sin bloquearse
  }
}

function readSnapshot(campusSlug: string): CampusDataset | null {
  try {
    const raw = localStorage.getItem(getSnapshotKey(campusSlug));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== SNAPSHOT_VERSION || !isValidDataset(parsed.data)) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

async function fetchFromSupabase(requestedSlug: string): Promise<CampusDataset | null> {
  if (!supabase) return null;
  try {
    const campusesRes = await supabase
      .from('campuses')
      .select('id, slug, nombre, nombre_corto, plano_url, bounds_width, bounds_height, meters_per_pixel, center_lat, center_lng, activo')
      .eq('activo', true)
      .order('nombre');

    if (campusesRes.error || !campusesRes.data || campusesRes.data.length === 0) return null;

    const availableCampuses = campusesRes.data.map(mapCampus);
    const activeCampus =
      availableCampuses.find((c) => c.slug === requestedSlug) ??
      availableCampuses.find((c) => c.slug === DEFAULT_CAMPUS_SLUG) ??
      availableCampuses[0];

    if (!activeCampus) return null;

    const [nodesRes, edgesRes, profilesRes, officesRes, gpsRes] = await Promise.all([
      supabase
        .from('campus_nodes')
        .select('id, campus_id, x, y, tipo, nombre, codigo, terminal, updated_at')
        .eq('campus_id', activeCampus.id),
      supabase
        .from('campus_edges')
        .select('id, campus_id, from_node, to_node, peso, bidireccional, activa')
        .eq('campus_id', activeCampus.id)
        .eq('activa', true),
      supabase
        .from('building_profiles')
        .select('node_id, campus_id, descripcion, horario, responsable, imagen_url, tags, updated_at')
        .eq('campus_id', activeCampus.id),
      supabase
        .from('campus_offices')
        .select('id, campus_id, node_id, nombre, piso_o_ubicacion, horario, tramites, keywords, activa, updated_at')
        .eq('campus_id', activeCampus.id)
        .eq('activa', true),
      supabase
        .from('gps_calibration_points')
        .select('id, campus_id, etiqueta, lat, lng, canvas_x, canvas_y, activo')
        .eq('campus_id', activeCampus.id)
        .eq('activo', true),
    ]);

    if (nodesRes.error || edgesRes.error || profilesRes.error || officesRes.error || gpsRes.error) return null;

    const nodes = (nodesRes.data ?? []).map(mapNode).filter((n): n is CampusNode => n !== null);
    if (nodes.length === 0 && activeCampus.slug === DEFAULT_CAMPUS_SLUG) return null;

    const validIds = new Set(nodes.map((n) => n.id));
    const edges = (edgesRes.data ?? []).map((row) => mapEdge(row, validIds)).filter((e): e is CampusEdge => e !== null);
    const profiles = (profilesRes.data ?? []).map(mapProfile);
    const offices = (officesRes.data ?? []).map(mapOffice);
    const gpsCalibrationPoints = (gpsRes.data ?? [])
      .map(mapGpsPoint)
      .filter((p): p is GpsCalibrationPoint => p !== null);

    return {
      campus: activeCampus,
      availableCampuses,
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
  const defaultCampus: CampusConfig = { ...DEFAULT_ITSCE_CAMPUS };
  return {
    campus: defaultCampus,
    availableCampuses: [{ ...defaultCampus }],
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
 * Estrategia híbrida resiliente por tenant (Network -> localStorage Cache -> Local Static Dataset).
 * Nunca lanza excepciones al consumidor.
 */
export async function loadCampusData(campusSlug?: string): Promise<CampusLoadResult> {
  const slug = sanitizeCampusSlug(campusSlug) ?? resolveActiveCampusSlug();
  const remote = await fetchFromSupabase(slug);
  if (remote) {
    saveSnapshot(remote.campus.slug, remote);
    return { data: remote, source: 'supabase' };
  }

  const cached =
    readSnapshot(slug) ??
    (slug !== DEFAULT_CAMPUS_SLUG ? readSnapshot(DEFAULT_CAMPUS_SLUG) : null);
  if (cached) {
    return { data: cached, source: 'cache' };
  }

  return { data: buildLocalDataset(), source: 'local' };
}

function invalidateCache(campusSlug?: string): void {
  try {
    if (campusSlug) {
      localStorage.removeItem(getSnapshotKey(campusSlug));
      return;
    }
    localStorage.removeItem(LEGACY_SNAPSHOT_KEY);
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(SNAPSHOT_KEY_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((key) => localStorage.removeItem(key));
  } catch {
    // Modo privado o almacenamiento no disponible
  }
}

export const CampusRepository = {
  loadCampusData,
  buildLocalDataset,
  invalidateCache,
} as const;
