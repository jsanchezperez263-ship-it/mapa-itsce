import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { sanitizeCampusSlug } from '../lib/campus-resolver';
import type {
  CampusConfig,
  CampusEdge,
  CampusNode,
  CampusOffice,
  GpsCalibrationPoint,
  GraphNodeCreateTipo,
} from '../types/map';
import { CampusRepository } from './campus-repository';
import {
  supabase,
  type CampusNodeRow,
  type CampusOfficeRow,
  type CampusRow,
  type Database,
  type GpsCalibrationPointRow,
} from './supabase';

export type AdminResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: string };

export interface OfficeInput {
  readonly nombre: string;
  readonly nodeId: string | null;
  readonly pisoOUbicacion: string | null;
  readonly horario: string | null;
  readonly tramites: string[];
  readonly keywords: string[];
  readonly activa: boolean;
}

export interface NodeProfileInput {
  readonly id: string;
  readonly tipo: 'edificio' | 'cruce';
  readonly nombre: string;
  readonly codigo: string | null;
  readonly x: number;
  readonly y: number;
  readonly descripcion: string;
  readonly horario: string;
  readonly responsable: string | null;
  readonly imagenUrl: string | null;
  readonly tags: string[];
}

export interface GpsPointInput {
  readonly id?: string;
  readonly etiqueta: string;
  readonly lat: number;
  readonly lng: number;
  readonly canvasX: number;
  readonly canvasY: number;
  readonly activo: boolean;
}

export interface AdminCatalogData {
  readonly offices: CampusOffice[];
  readonly gpsPoints: GpsCalibrationPoint[];
}

export interface CampusUpsertInput {
  readonly slug: string;
  readonly nombre: string;
  readonly nombreCorto: string;
  readonly planoUrl: string;
  readonly boundsWidth: number;
  readonly boundsHeight: number;
  readonly metersPerPixel: number;
  readonly activo?: boolean;
}

export interface CreateGraphNodeInput {
  readonly campusId: string;
  readonly nombre: string;
  readonly tipo: GraphNodeCreateTipo;
  readonly codigo?: string | null;
  readonly x: number;
  readonly y: number;
}

const toNumber = (v: number | string): number => (typeof v === 'number' ? v : Number.parseFloat(v));

function mapOfficeRow(row: CampusOfficeRow): CampusOffice {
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

function mapGpsRow(row: GpsCalibrationPointRow): GpsCalibrationPoint {
  return {
    id: row.id,
    etiqueta: row.etiqueta,
    lat: row.lat,
    lng: row.lng,
    canvasX: toNumber(row.canvas_x),
    canvasY: toNumber(row.canvas_y),
    activo: row.activo,
  };
}

function mapCampusRow(row: Omit<CampusRow, 'created_at' | 'updated_at'>): CampusConfig {
  return {
    id: row.id,
    slug: row.slug,
    nombre: row.nombre,
    nombreCorto: row.nombre_corto,
    planoUrl: row.plano_url,
    boundsWidth: row.bounds_width,
    boundsHeight: row.bounds_height,
    metersPerPixel: row.meters_per_pixel,
    centerLat: row.center_lat,
    centerLng: row.center_lng,
    activo: row.activo,
  };
}

function mapNodeRow(row: CampusNodeRow): CampusNode {
  const node: CampusNode = {
    id: row.id,
    x: toNumber(row.x),
    y: toNumber(row.y),
    tipo: row.tipo === 'edificio' ? 'edificio' : 'cruce',
    nombre: row.nombre ?? '',
  };
  if (row.codigo) node.codigo = row.codigo;
  if (row.terminal) node.terminal = true;
  return node;
}

async function requireAuthenticatedClient(): Promise<
  { readonly ok: true; readonly client: SupabaseClient<Database> } | { readonly ok: false; readonly error: string }
> {
  if (!supabase) {
    return {
      ok: false,
      error: 'Supabase no está configurado (modo offline). Define VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY.',
    };
  }
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session) {
    return { ok: false, error: 'Sesión administrativa no válida. Inicia sesión para guardar cambios.' };
  }
  return { ok: true, client: supabase };
}

export function isSupabaseConfigured(): boolean {
  return supabase !== null;
}

export async function getAdminSession(): Promise<Session | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error) return null;
  return data.session;
}

export async function signInAdmin(email: string, password: string): Promise<AdminResult<Session>> {
  if (!supabase) {
    return {
      ok: false,
      error: 'Supabase no está configurado. La administración en línea requiere credenciales en .env.',
    };
  }
  const cleanEmail = email.trim();
  if (!cleanEmail || !password) {
    return { ok: false, error: 'Ingresa correo y contraseña.' };
  }
  const { data, error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
  if (error || !data.session) {
    return { ok: false, error: error?.message ?? 'Credenciales inválidas.' };
  }
  return { ok: true, data: data.session };
}

export async function signOutAdmin(): Promise<AdminResult<null>> {
  if (!supabase) return { ok: true, data: null };
  const { error } = await supabase.auth.signOut();
  if (error) return { ok: false, error: error.message };
  return { ok: true, data: null };
}

export function onAuthStateChange(callback: (session: Session | null) => void): () => void {
  if (!supabase) return () => undefined;
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    callback(session);
  });
  return () => data.subscription.unsubscribe();
}

/** Obtiene todas las oficinas y puntos GPS (incluidos inactivos) para administración de un campus. */
export async function fetchAdminCatalog(campusId: string): Promise<AdminResult<AdminCatalogData>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  const [officesRes, gpsRes] = await Promise.all([
    auth.client
      .from('campus_offices')
      .select('id, campus_id, node_id, nombre, piso_o_ubicacion, horario, tramites, keywords, activa, updated_at')
      .eq('campus_id', campusId)
      .order('nombre', { ascending: true }),
    auth.client
      .from('gps_calibration_points')
      .select('id, campus_id, etiqueta, lat, lng, canvas_x, canvas_y, activo')
      .eq('campus_id', campusId)
      .order('etiqueta', { ascending: true }),
  ]);

  if (officesRes.error) return { ok: false, error: officesRes.error.message };
  if (gpsRes.error) return { ok: false, error: gpsRes.error.message };

  return {
    ok: true,
    data: {
      offices: (officesRes.data ?? []).map(mapOfficeRow),
      gpsPoints: (gpsRes.data ?? []).map(mapGpsRow),
    },
  };
}

export async function createOffice(campusId: string, input: OfficeInput): Promise<AdminResult<CampusOffice>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  const { data, error } = await auth.client
    .from('campus_offices')
    .insert({
      campus_id: campusId,
      nombre: input.nombre.trim(),
      node_id: input.nodeId,
      piso_o_ubicacion: input.pisoOUbicacion?.trim() || null,
      horario: input.horario?.trim() || null,
      tramites: input.tramites,
      keywords: input.keywords,
      activa: input.activa,
    })
    .select('id, campus_id, node_id, nombre, piso_o_ubicacion, horario, tramites, keywords, activa, updated_at')
    .single();

  if (error || !data) return { ok: false, error: error?.message ?? 'No se pudo crear la oficina.' };
  CampusRepository.invalidateCache(campusId);
  return { ok: true, data: mapOfficeRow(data) };
}

export async function updateOffice(campusId: string, id: string, input: OfficeInput): Promise<AdminResult<CampusOffice>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  const { data, error } = await auth.client
    .from('campus_offices')
    .update({
      nombre: input.nombre.trim(),
      node_id: input.nodeId,
      piso_o_ubicacion: input.pisoOUbicacion?.trim() || null,
      horario: input.horario?.trim() || null,
      tramites: input.tramites,
      keywords: input.keywords,
      activa: input.activa,
    })
    .eq('id', id)
    .eq('campus_id', campusId)
    .select('id, campus_id, node_id, nombre, piso_o_ubicacion, horario, tramites, keywords, activa, updated_at')
    .single();

  if (error || !data) return { ok: false, error: error?.message ?? 'No se pudo actualizar la oficina.' };
  CampusRepository.invalidateCache(campusId);
  return { ok: true, data: mapOfficeRow(data) };
}

export async function relocateOffice(
  campusId: string,
  id: string,
  nodeId: string | null,
): Promise<AdminResult<null>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  const { error } = await auth.client
    .from('campus_offices')
    .update({ node_id: nodeId })
    .eq('id', id)
    .eq('campus_id', campusId);
  if (error) return { ok: false, error: error.message };
  CampusRepository.invalidateCache(campusId);
  return { ok: true, data: null };
}

export async function toggleOfficeActive(
  campusId: string,
  id: string,
  activa: boolean,
): Promise<AdminResult<null>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  const { error } = await auth.client
    .from('campus_offices')
    .update({ activa })
    .eq('id', id)
    .eq('campus_id', campusId);
  if (error) return { ok: false, error: error.message };
  CampusRepository.invalidateCache(campusId);
  return { ok: true, data: null };
}

export async function updateNodeAndProfile(campusId: string, input: NodeProfileInput): Promise<AdminResult<null>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  const cleanName = input.nombre.trim();
  if (input.tipo === 'edificio' && !cleanName) {
    return { ok: false, error: 'El nombre del edificio no puede estar vacío.' };
  }
  if (!Number.isFinite(input.x) || !Number.isFinite(input.y)) {
    return { ok: false, error: 'Las coordenadas (x, y) deben ser numéricas válidas.' };
  }

  const { error: nodeError } = await auth.client
    .from('campus_nodes')
    .update({
      nombre: cleanName,
      codigo: input.codigo?.trim() || null,
      x: Math.round(input.x),
      y: Math.round(input.y),
    })
    .eq('id', input.id)
    .eq('campus_id', campusId);

  if (nodeError) return { ok: false, error: nodeError.message };

  if (input.tipo === 'edificio') {
    const { error: profileError } = await auth.client.from('building_profiles').upsert(
      {
        node_id: input.id,
        campus_id: campusId,
        descripcion: input.descripcion.trim(),
        horario: input.horario.trim(),
        responsable: input.responsable?.trim() || null,
        imagen_url: input.imagenUrl?.trim() || null,
        tags: input.tags,
      },
      { onConflict: 'node_id' },
    );
    if (profileError) return { ok: false, error: profileError.message };
  }

  await recalculateCampusEdgeWeights(campusId);
  CampusRepository.invalidateCache(campusId);
  return { ok: true, data: null };
}

export async function upsertGpsPoint(
  campusId: string,
  input: GpsPointInput,
): Promise<AdminResult<GpsCalibrationPoint>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  const label = input.etiqueta.trim();
  if (!label) return { ok: false, error: 'Ingresa una etiqueta para el punto de control.' };
  if (
    !Number.isFinite(input.lat) ||
    input.lat < -90 ||
    input.lat > 90 ||
    !Number.isFinite(input.lng) ||
    input.lng < -180 ||
    input.lng > 180
  ) {
    return { ok: false, error: 'Latitud o longitud fuera de rango.' };
  }
  if (!Number.isFinite(input.canvasX) || !Number.isFinite(input.canvasY)) {
    return { ok: false, error: 'Coordenadas del plano inválidas.' };
  }

  const payload = {
    etiqueta: label,
    lat: input.lat,
    lng: input.lng,
    canvas_x: Math.round(input.canvasX),
    canvas_y: Math.round(input.canvasY),
    activo: input.activo,
  };

  const query = input.id
    ? auth.client
        .from('gps_calibration_points')
        .update(payload)
        .eq('id', input.id)
        .eq('campus_id', campusId)
        .select('id, campus_id, etiqueta, lat, lng, canvas_x, canvas_y, activo')
        .single()
    : auth.client
        .from('gps_calibration_points')
        .insert({ ...payload, campus_id: campusId })
        .select('id, campus_id, etiqueta, lat, lng, canvas_x, canvas_y, activo')
        .single();

  const { data, error } = await query;
  if (error || !data) return { ok: false, error: error?.message ?? 'No se pudo guardar el punto GPS.' };
  CampusRepository.invalidateCache(campusId);
  return { ok: true, data: mapGpsRow(data) };
}

export async function toggleGpsPointActive(
  campusId: string,
  id: string,
  activo: boolean,
): Promise<AdminResult<null>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  const { error } = await auth.client
    .from('gps_calibration_points')
    .update({ activo })
    .eq('id', id)
    .eq('campus_id', campusId);
  if (error) return { ok: false, error: error.message };
  CampusRepository.invalidateCache(campusId);
  return { ok: true, data: null };
}

export async function deleteGpsPoint(campusId: string, id: string): Promise<AdminResult<null>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  const { error } = await auth.client
    .from('gps_calibration_points')
    .delete()
    .eq('id', id)
    .eq('campus_id', campusId);
  if (error) return { ok: false, error: error.message };
  CampusRepository.invalidateCache(campusId);
  return { ok: true, data: null };
}

const BUILDING_IMAGES_BUCKET = 'building-images';
const MAX_IMAGE_BYTES = 3 * 1024 * 1024; // 3 MB
const ALLOWED_IMAGE_TYPES = new Set(['image/webp', 'image/jpeg', 'image/png']);
const MAX_IMAGE_DIMENSION = 1600;

/** Comprime/redimensiona la imagen en cliente para mantenerse ágil y bajo 3 MB. */
async function prepareImageBlob(file: File): Promise<{ blob: Blob; contentType: string; ext: string } | null> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) return null;

  // Si ya es pequeña y es webp/jpeg/png válida, intentar optimización suave solo si supera 450 KB
  if (file.size <= 450 * 1024) {
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
    return { blob: file, contentType: file.type, ext };
  }

  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return file.size <= MAX_IMAGE_BYTES
        ? { blob: file, contentType: file.type, ext: file.type === 'image/png' ? 'png' : 'jpg' }
        : null;
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const toBlob = (mime: string, quality: number): Promise<Blob | null> =>
      new Promise((resolve) => canvas.toBlob(resolve, mime, quality));

    const webp = await toBlob('image/webp', 0.84);
    if (webp && webp.type === 'image/webp' && webp.size <= MAX_IMAGE_BYTES) {
      return { blob: webp, contentType: 'image/webp', ext: 'webp' };
    }
    const jpeg = await toBlob('image/jpeg', 0.84);
    if (jpeg && jpeg.size <= MAX_IMAGE_BYTES) {
      return { blob: jpeg, contentType: 'image/jpeg', ext: 'jpg' };
    }
    return null;
  } catch {
    if (file.size <= MAX_IMAGE_BYTES) {
      const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
      return { blob: file, contentType: file.type, ext };
    }
    return null;
  }
}

/** Sube una fotografía de edificio a Supabase Storage (`building-images`) y devuelve su URL pública. */
export async function uploadBuildingImage(
  campusId: string,
  nodeId: string,
  file: File,
): Promise<AdminResult<string>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return { ok: false, error: 'Formato no permitido. Usa WebP, JPG o PNG.' };
  }

  const prepared = await prepareImageBlob(file);
  if (!prepared || prepared.blob.size > MAX_IMAGE_BYTES) {
    return { ok: false, error: 'La imagen supera el límite de 3 MB tras compresión.' };
  }

  const safeCampus = campusId.replace(/[^a-zA-Z0-9_-]/g, '') || 'itsce';
  const safeNode = nodeId.replace(/[^a-zA-Z0-9_-]/g, '');
  const objectPath = `${safeCampus}/${safeNode}-${Date.now()}.${prepared.ext}`;

  const { error: uploadError } = await auth.client.storage
    .from(BUILDING_IMAGES_BUCKET)
    .upload(objectPath, prepared.blob, {
      contentType: prepared.contentType,
      cacheControl: '3600',
      upsert: true,
    });

  if (uploadError) {
    return { ok: false, error: uploadError.message };
  }

  const { data: publicData } = auth.client.storage.from(BUILDING_IMAGES_BUCKET).getPublicUrl(objectPath);
  const publicUrl = publicData.publicUrl;

  const { data: updatedRows, error: updateErr } = await auth.client
    .from('building_profiles')
    .update({ imagen_url: publicUrl })
    .eq('node_id', nodeId)
    .eq('campus_id', campusId)
    .select('node_id');

  if (updateErr) {
    return { ok: false, error: `Foto subida, pero falló al guardar URL: ${updateErr.message}` };
  }

  if (!updatedRows || updatedRows.length === 0) {
    const { error: insertErr } = await auth.client.from('building_profiles').insert({
      node_id: nodeId,
      campus_id: campusId,
      descripcion: '',
      horario: '',
      responsable: null,
      imagen_url: publicUrl,
      tags: [],
    });
    if (insertErr) {
      return { ok: false, error: `Foto subida, pero falló al crear ficha: ${insertErr.message}` };
    }
  }

  CampusRepository.invalidateCache(campusId);
  return { ok: true, data: publicUrl };
}

const MAX_CAMPUS_MAP_BYTES = 8 * 1024 * 1024; // 8 MB para planos arquitectónicos sin degradar nitidez

/** Detecta resolución natural (`naturalWidth × naturalHeight`) de una imagen local antes de subirla. */
export async function detectImageDimensions(file: File): Promise<{ width: number; height: number } | null> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) return null;
  try {
    const bitmap = await createImageBitmap(file);
    const dims = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    if (dims.width > 0 && dims.height > 0) return dims;
  } catch {
    // Fallback vía <img> si el navegador no decodifica con createImageBitmap
  }

  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(
        img.naturalWidth > 0 && img.naturalHeight > 0
          ? { width: img.naturalWidth, height: img.naturalHeight }
          : null,
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

/** Sube el plano arquitectónico de un campus al bucket público y devuelve su URL y dimensiones exactas. */
export async function uploadCampusMapImage(
  slug: string,
  file: File,
): Promise<AdminResult<{ publicUrl: string; width: number; height: number }>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  const cleanSlug = sanitizeCampusSlug(slug);
  if (!cleanSlug) {
    return { ok: false, error: 'Ingresa un slug válido (mín. 2 caracteres, solo minúsculas/números/guiones) antes de subir.' };
  }
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return { ok: false, error: 'Formato de plano no permitido. Usa WebP, JPG o PNG.' };
  }
  if (file.size > MAX_CAMPUS_MAP_BYTES) {
    return { ok: false, error: 'El plano supera el límite de 8 MB.' };
  }

  const dims = await detectImageDimensions(file);
  if (!dims) {
    return { ok: false, error: 'No se pudieron leer las dimensiones del plano.' };
  }

  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const objectPath = `campus-maps/${cleanSlug}-${Date.now()}.${ext}`;

  const { error: uploadError } = await auth.client.storage
    .from(BUILDING_IMAGES_BUCKET)
    .upload(objectPath, file, {
      contentType: file.type,
      cacheControl: '3600',
      upsert: true,
    });

  if (uploadError) {
    return { ok: false, error: uploadError.message };
  }

  const { data: publicData } = auth.client.storage.from(BUILDING_IMAGES_BUCKET).getPublicUrl(objectPath);
  return {
    ok: true,
    data: {
      publicUrl: publicData.publicUrl,
      width: dims.width,
      height: dims.height,
    },
  };
}

/** Crea o actualiza un plantel/campus en `public.campuses`. */
export async function createOrUpdateCampus(input: CampusUpsertInput): Promise<AdminResult<CampusConfig>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  const cleanSlug = sanitizeCampusSlug(input.slug);
  if (!cleanSlug) {
    return { ok: false, error: 'El slug del plantel es inválido (usa minúsculas, números y guiones, ej. it-villahermosa).' };
  }
  const nombre = input.nombre.trim();
  const nombreCorto = input.nombreCorto.trim();
  const planoUrl = input.planoUrl.trim();
  if (!nombre || !nombreCorto) {
    return { ok: false, error: 'Ingresa el nombre completo y el nombre corto del plantel.' };
  }
  if (!planoUrl) {
    return { ok: false, error: 'Sube una imagen del plano o indica su URL.' };
  }
  if (!Number.isFinite(input.boundsWidth) || input.boundsWidth <= 0 || !Number.isFinite(input.boundsHeight) || input.boundsHeight <= 0) {
    return { ok: false, error: 'Las dimensiones del plano (ancho × alto) deben ser mayores a 0.' };
  }
  if (!Number.isFinite(input.metersPerPixel) || input.metersPerPixel <= 0) {
    return { ok: false, error: 'La escala metros/píxel debe ser mayor a 0.' };
  }

  const { data, error } = await auth.client
    .from('campuses')
    .upsert(
      {
        id: cleanSlug,
        slug: cleanSlug,
        nombre,
        nombre_corto: nombreCorto,
        plano_url: planoUrl,
        bounds_width: Math.round(input.boundsWidth),
        bounds_height: Math.round(input.boundsHeight),
        meters_per_pixel: input.metersPerPixel,
        activo: input.activo ?? true,
      },
      { onConflict: 'id' },
    )
    .select('id, slug, nombre, nombre_corto, plano_url, bounds_width, bounds_height, meters_per_pixel, center_lat, center_lng, activo')
    .single();

  if (error || !data) {
    return { ok: false, error: error?.message ?? 'No se pudo guardar el campus.' };
  }

  CampusRepository.invalidateCache();
  return { ok: true, data: mapCampusRow(data) };
}

/** Crea un nodo visual en el grafo del campus (edificio, cruce peatonal o acceso). */
export async function createGraphNode(input: CreateGraphNodeInput): Promise<AdminResult<CampusNode>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  if (!Number.isFinite(input.x) || !Number.isFinite(input.y)) {
    return { ok: false, error: 'Coordenadas inválidas para el nodo.' };
  }

  const safeCampus = input.campusId.replace(/[^a-zA-Z0-9_-]/g, '') || 'campus';
  const id = `${safeCampus}_n_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const isAcceso = input.tipo === 'acceso';
  const dbTipo: 'edificio' | 'cruce' = input.tipo === 'cruce' ? 'cruce' : 'edificio';
  const rawName = input.nombre.trim();
  const resolvedName =
    rawName ||
    (isAcceso
      ? 'Acceso peatonal'
      : dbTipo === 'edificio'
        ? `Edificio ${Date.now().toString().slice(-3)}`
        : '');
  const resolvedCode = isAcceso ? input.codigo?.trim() || 'ACC' : input.codigo?.trim() || null;

  const { data, error } = await auth.client
    .from('campus_nodes')
    .insert({
      id,
      campus_id: input.campusId,
      x: Math.round(input.x),
      y: Math.round(input.y),
      tipo: dbTipo,
      nombre: resolvedName,
      codigo: resolvedCode,
      terminal: false,
    })
    .select('id, campus_id, x, y, tipo, nombre, codigo, terminal, updated_at')
    .single();

  if (error || !data) {
    return { ok: false, error: error?.message ?? 'No se pudo crear el nodo en el grafo.' };
  }

  if (dbTipo === 'edificio') {
    const { error: profileError } = await auth.client.from('building_profiles').upsert(
      {
        node_id: id,
        campus_id: input.campusId,
        descripcion: isAcceso ? 'Punto de acceso o entrada peatonal al campus.' : '',
        horario: 'Lun–Vie 07:00–20:00',
        responsable: null,
        imagen_url: null,
        tags: isAcceso ? ['acceso'] : [],
      },
      { onConflict: 'node_id' },
    );
    if (profileError) {
      return { ok: false, error: `Nodo creado, pero falló la ficha inicial: ${profileError.message}` };
    }
  }

  CampusRepository.invalidateCache(input.campusId);
  return { ok: true, data: mapNodeRow(data) };
}

/** Elimina un nodo y todas sus aristas incidentes dentro del campus. */
export async function deleteGraphNode(campusId: string, nodeId: string): Promise<AdminResult<null>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  const [fromErr, toErr] = await Promise.all([
    auth.client.from('campus_edges').delete().eq('campus_id', campusId).eq('from_node', nodeId),
    auth.client.from('campus_edges').delete().eq('campus_id', campusId).eq('to_node', nodeId),
  ]);
  if (fromErr.error) return { ok: false, error: fromErr.error.message };
  if (toErr.error) return { ok: false, error: toErr.error.message };

  const { error } = await auth.client
    .from('campus_nodes')
    .delete()
    .eq('id', nodeId)
    .eq('campus_id', campusId);

  if (error) return { ok: false, error: error.message };
  CampusRepository.invalidateCache(campusId);
  return { ok: true, data: null };
}

/** Conecta dos nodos calculando automáticamente el peso euclidiano en píxeles. */
export async function createGraphEdge(
  campusId: string,
  fromNodeId: string,
  toNodeId: string,
  bidireccional = true,
): Promise<AdminResult<CampusEdge>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  if (!fromNodeId || !toNodeId || fromNodeId === toNodeId) {
    return { ok: false, error: 'Selecciona dos nodos distintos para conectar.' };
  }

  const [nodesRes, dupRes] = await Promise.all([
    auth.client
      .from('campus_nodes')
      .select('id, x, y')
      .eq('campus_id', campusId)
      .in('id', [fromNodeId, toNodeId]),
    auth.client
      .from('campus_edges')
      .select('id, from_node, to_node')
      .eq('campus_id', campusId)
      .in('from_node', [fromNodeId, toNodeId])
      .in('to_node', [fromNodeId, toNodeId]),
  ]);

  if (nodesRes.error) return { ok: false, error: nodesRes.error.message };
  if (dupRes.error) return { ok: false, error: dupRes.error.message };

  const fromNode = nodesRes.data?.find((n) => n.id === fromNodeId);
  const toNode = nodesRes.data?.find((n) => n.id === toNodeId);
  if (!fromNode || !toNode) {
    return { ok: false, error: 'Alguno de los nodos ya no existe en este campus.' };
  }

  const exists = (dupRes.data ?? []).some(
    (e) =>
      (e.from_node === fromNodeId && e.to_node === toNodeId) ||
      (e.from_node === toNodeId && e.to_node === fromNodeId),
  );
  if (exists) {
    return { ok: false, error: 'Ya existe un tramo entre estos dos nodos.' };
  }

  const peso = Math.max(
    1,
    Math.round(Math.hypot(toNumber(toNode.x) - toNumber(fromNode.x), toNumber(toNode.y) - toNumber(fromNode.y))),
  );

  const { data, error } = await auth.client
    .from('campus_edges')
    .insert({
      campus_id: campusId,
      from_node: fromNodeId,
      to_node: toNodeId,
      peso,
      bidireccional,
      activa: true,
    })
    .select('id, from_node, to_node, peso, bidireccional')
    .single();

  if (error || !data) {
    return { ok: false, error: error?.message ?? 'No se pudo guardar la conexión.' };
  }

  CampusRepository.invalidateCache(campusId);
  return {
    ok: true,
    data: {
      id: data.id,
      from: data.from_node,
      to: data.to_node,
      peso: data.peso !== null ? toNumber(data.peso) : peso,
      bidireccional: data.bidireccional,
    },
  };
}

/** Elimina una arista por ID (o por par de nodos si el cache local no tenía ID). */
export async function deleteGraphEdge(
  campusId: string,
  edgeId?: string,
  fallbackPair?: { readonly from: string; readonly to: string },
): Promise<AdminResult<null>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  if (edgeId) {
    const { error } = await auth.client
      .from('campus_edges')
      .delete()
      .eq('id', edgeId)
      .eq('campus_id', campusId);
    if (error) return { ok: false, error: error.message };
  } else if (fallbackPair) {
    const [ab, ba] = await Promise.all([
      auth.client
        .from('campus_edges')
        .delete()
        .eq('campus_id', campusId)
        .eq('from_node', fallbackPair.from)
        .eq('to_node', fallbackPair.to),
      auth.client
        .from('campus_edges')
        .delete()
        .eq('campus_id', campusId)
        .eq('from_node', fallbackPair.to)
        .eq('to_node', fallbackPair.from),
    ]);
    if (ab.error) return { ok: false, error: ab.error.message };
    if (ba.error) return { ok: false, error: ba.error.message };
  } else {
    return { ok: false, error: 'Identificador de arista faltante.' };
  }

  CampusRepository.invalidateCache(campusId);
  return { ok: true, data: null };
}

/** Recalcula el peso euclidiano de todas las aristas del campus respecto a sus nodos actuales. */
export async function recalculateCampusEdgeWeights(
  campusId: string,
): Promise<AdminResult<{ readonly updated: number; readonly total: number }>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  const [nodesRes, edgesRes] = await Promise.all([
    auth.client.from('campus_nodes').select('id, x, y').eq('campus_id', campusId),
    auth.client.from('campus_edges').select('id, from_node, to_node, peso').eq('campus_id', campusId),
  ]);

  if (nodesRes.error) return { ok: false, error: nodesRes.error.message };
  if (edgesRes.error) return { ok: false, error: edgesRes.error.message };

  const nodeCoords = new Map<string, { x: number; y: number }>();
  for (const n of nodesRes.data ?? []) {
    nodeCoords.set(n.id, { x: toNumber(n.x), y: toNumber(n.y) });
  }

  const edges = edgesRes.data ?? [];
  const updates: PromiseLike<{ error: { message: string } | null }>[] = [];
  for (const edge of edges) {
    const a = nodeCoords.get(edge.from_node);
    const b = nodeCoords.get(edge.to_node);
    if (!a || !b) continue;
    const nextPeso = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y)));
    const prevPeso = edge.peso !== null ? Math.round(toNumber(edge.peso)) : null;
    if (prevPeso !== nextPeso) {
      updates.push(
        auth.client
          .from('campus_edges')
          .update({ peso: nextPeso })
          .eq('id', edge.id)
          .eq('campus_id', campusId),
      );
    }
  }

  if (updates.length > 0) {
    const results = await Promise.all(updates);
    const firstError = results.find((r) => r.error !== null)?.error;
    if (firstError) return { ok: false, error: firstError.message };
    CampusRepository.invalidateCache(campusId);
  }

  return { ok: true, data: { updated: updates.length, total: edges.length } };
}

export const AdminService = {
  isSupabaseConfigured,
  getAdminSession,
  signInAdmin,
  signOutAdmin,
  onAuthStateChange,
  fetchAdminCatalog,
  createOffice,
  updateOffice,
  relocateOffice,
  toggleOfficeActive,
  updateNodeAndProfile,
  upsertGpsPoint,
  toggleGpsPointActive,
  deleteGpsPoint,
  uploadBuildingImage,
  detectImageDimensions,
  uploadCampusMapImage,
  createOrUpdateCampus,
  createGraphNode,
  deleteGraphNode,
  createGraphEdge,
  deleteGraphEdge,
  recalculateCampusEdgeWeights,
} as const;
