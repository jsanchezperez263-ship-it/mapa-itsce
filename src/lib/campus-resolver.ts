export const DEFAULT_CAMPUS_SLUG = 'itsce';

const RESERVED_PATH_SEGMENTS = new Set([
  'api',
  'imagenes',
  'iconos',
  'assets',
  'sw.js',
  'manifest.webmanifest',
  'favicon.ico',
]);

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Normaliza y valida un slug de campus (solo minúsculas alfanuméricas y guiones internos, 2-48 chars).
 * Retorna `null` si el valor es vacío, inválido o reservado.
 */
export function sanitizeCampusSlug(raw?: string | null): string | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized.length < 2 || normalized.length > 48) return null;
  if (RESERVED_PATH_SEGMENTS.has(normalized)) return null;
  if (!SLUG_PATTERN.test(normalized)) return null;
  return normalized;
}

/**
 * Resuelve el slug del plantel activo en el siguiente orden de prioridad:
 * 1. Query param `?campus=<slug>`
 * 2. Primer segmento de `pathname` (`/<slug>`), ignorando rutas reservadas
 * 3. `DEFAULT_CAMPUS_SLUG` (`'itsce'`)
 */
export function resolveActiveCampusSlug(loc?: { search: string; pathname: string }): string {
  const target =
    loc ??
    (typeof window !== 'undefined'
      ? { search: window.location.search, pathname: window.location.pathname }
      : { search: '', pathname: '/' });

  try {
    const params = new URLSearchParams(target.search);
    const fromQuery = sanitizeCampusSlug(params.get('campus'));
    if (fromQuery) return fromQuery;
  } catch {
    // URLSearchParams inválido; continuar con pathname
  }

  const segments = target.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length > 0) {
    const first = sanitizeCampusSlug(segments[0]);
    if (first) return first;
  }

  return DEFAULT_CAMPUS_SLUG;
}

/**
 * Construye una URL relativa preservando el hash opcional y usando `?campus=<slug>`
 * (o `/` limpio cuando se vuelve al plantel predeterminado `'itsce'`).
 */
export function buildCampusUrl(slug: string, hash = ''): string {
  const cleanSlug = sanitizeCampusSlug(slug) ?? DEFAULT_CAMPUS_SLUG;
  const cleanHash = hash ? (hash.startsWith('#') ? hash : `#${hash}`) : '';
  if (cleanSlug === DEFAULT_CAMPUS_SLUG) {
    return `/${cleanHash}`;
  }
  return `/?campus=${encodeURIComponent(cleanSlug)}${cleanHash}`;
}
