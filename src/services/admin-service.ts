import type { Session, SupabaseClient } from '@supabase/supabase-js';
import type { CampusOffice, GpsCalibrationPoint } from '../types/map';
import { CampusRepository } from './campus-repository';
import {
  supabase,
  type CampusOfficeRow,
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

/** Obtiene todas las oficinas y puntos GPS (incluidos inactivos) para administración. */
export async function fetchAdminCatalog(): Promise<AdminResult<AdminCatalogData>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  const [officesRes, gpsRes] = await Promise.all([
    auth.client
      .from('campus_offices')
      .select('id, node_id, nombre, piso_o_ubicacion, horario, tramites, keywords, activa, updated_at')
      .order('nombre', { ascending: true }),
    auth.client
      .from('gps_calibration_points')
      .select('id, etiqueta, lat, lng, canvas_x, canvas_y, activo')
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

export async function createOffice(input: OfficeInput): Promise<AdminResult<CampusOffice>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  const { data, error } = await auth.client
    .from('campus_offices')
    .insert({
      nombre: input.nombre.trim(),
      node_id: input.nodeId,
      piso_o_ubicacion: input.pisoOUbicacion?.trim() || null,
      horario: input.horario?.trim() || null,
      tramites: input.tramites,
      keywords: input.keywords,
      activa: input.activa,
    })
    .select('id, node_id, nombre, piso_o_ubicacion, horario, tramites, keywords, activa, updated_at')
    .single();

  if (error || !data) return { ok: false, error: error?.message ?? 'No se pudo crear la oficina.' };
  CampusRepository.invalidateCache();
  return { ok: true, data: mapOfficeRow(data) };
}

export async function updateOffice(id: string, input: OfficeInput): Promise<AdminResult<CampusOffice>> {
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
    .select('id, node_id, nombre, piso_o_ubicacion, horario, tramites, keywords, activa, updated_at')
    .single();

  if (error || !data) return { ok: false, error: error?.message ?? 'No se pudo actualizar la oficina.' };
  CampusRepository.invalidateCache();
  return { ok: true, data: mapOfficeRow(data) };
}

export async function relocateOffice(id: string, nodeId: string | null): Promise<AdminResult<null>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  const { error } = await auth.client.from('campus_offices').update({ node_id: nodeId }).eq('id', id);
  if (error) return { ok: false, error: error.message };
  CampusRepository.invalidateCache();
  return { ok: true, data: null };
}

export async function toggleOfficeActive(id: string, activa: boolean): Promise<AdminResult<null>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  const { error } = await auth.client.from('campus_offices').update({ activa }).eq('id', id);
  if (error) return { ok: false, error: error.message };
  CampusRepository.invalidateCache();
  return { ok: true, data: null };
}

export async function updateNodeAndProfile(input: NodeProfileInput): Promise<AdminResult<null>> {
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
    .eq('id', input.id);

  if (nodeError) return { ok: false, error: nodeError.message };

  if (input.tipo === 'edificio') {
    const { error: profileError } = await auth.client.from('building_profiles').upsert(
      {
        node_id: input.id,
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

  CampusRepository.invalidateCache();
  return { ok: true, data: null };
}

export async function upsertGpsPoint(input: GpsPointInput): Promise<AdminResult<GpsCalibrationPoint>> {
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
        .select('id, etiqueta, lat, lng, canvas_x, canvas_y, activo')
        .single()
    : auth.client
        .from('gps_calibration_points')
        .insert(payload)
        .select('id, etiqueta, lat, lng, canvas_x, canvas_y, activo')
        .single();

  const { data, error } = await query;
  if (error || !data) return { ok: false, error: error?.message ?? 'No se pudo guardar el punto GPS.' };
  CampusRepository.invalidateCache();
  return { ok: true, data: mapGpsRow(data) };
}

export async function toggleGpsPointActive(id: string, activo: boolean): Promise<AdminResult<null>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  const { error } = await auth.client.from('gps_calibration_points').update({ activo }).eq('id', id);
  if (error) return { ok: false, error: error.message };
  CampusRepository.invalidateCache();
  return { ok: true, data: null };
}

export async function deleteGpsPoint(id: string): Promise<AdminResult<null>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  const { error } = await auth.client.from('gps_calibration_points').delete().eq('id', id);
  if (error) return { ok: false, error: error.message };
  CampusRepository.invalidateCache();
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
export async function uploadBuildingImage(nodeId: string, file: File): Promise<AdminResult<string>> {
  const auth = await requireAuthenticatedClient();
  if (!auth.ok) return auth;

  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return { ok: false, error: 'Formato no permitido. Usa WebP, JPG o PNG.' };
  }

  const prepared = await prepareImageBlob(file);
  if (!prepared || prepared.blob.size > MAX_IMAGE_BYTES) {
    return { ok: false, error: 'La imagen supera el límite de 3 MB tras compresión.' };
  }

  const safeNode = nodeId.replace(/[^a-zA-Z0-9_-]/g, '');
  const objectPath = `${safeNode}-${Date.now()}.${prepared.ext}`;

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
    .select('node_id');

  if (updateErr) {
    return { ok: false, error: `Foto subida, pero falló al guardar URL: ${updateErr.message}` };
  }

  if (!updatedRows || updatedRows.length === 0) {
    const { error: insertErr } = await auth.client.from('building_profiles').insert({
      node_id: nodeId,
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

  CampusRepository.invalidateCache();
  return { ok: true, data: publicUrl };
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
} as const;
