/** Configuración central de la app. Valores numéricos sobreescribibles vía `.env` (VITE_*). */
const numeroEnv = (valor: string | undefined, porDefecto: number): number => {
  const n = valor === undefined ? Number.NaN : Number.parseFloat(valor);
  return Number.isFinite(n) && n > 0 ? n : porDefecto;
};

export const MAP_IMAGE_URL = '/imagenes/mapa.webp';
/** Dimensiones nativas del plano = espacio de mundo de los nodos (se confirma con naturalWidth/Height al cargar). */
export const MAP_WORLD_SIZE = { width: 2350, height: 1567 } as const;

/** Calibrado con la tabla de construcción del plano (600 m = 1031 px ≈ 0.58 m/px). */
export const METERS_PER_PIXEL = numeroEnv(import.meta.env.VITE_METERS_PER_PIXEL, 0.58);
export const WALKING_SPEED_MPS = numeroEnv(import.meta.env.VITE_WALKING_SPEED_MPS, 1.25);
/** Ruta óptima + 2 alternativas (Yen, K = 3) */
export const ALTERNATIVE_ROUTES_K = 3;

/** Zoom máximo relativo al encuadre completo */
export const MAX_ZOOM = 15;
export const MAX_DEVICE_PIXEL_RATIO = 3;
export const HIT_RADIUS_MOUSE_PX = 16;
/** Área táctil mínima efectiva (px CSS) */
export const HIT_RADIUS_TOUCH_PX = 28;

export const ROUTE_COLORS = {
  main: '#69f916',
  alternatives: ['#2F6DB5', '#f97316'],
} as const;
