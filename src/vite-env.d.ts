/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_METERS_PER_PIXEL?: string;
  readonly VITE_WALKING_SPEED_MPS?: string;
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  __gpsSimulate?: (canvasX: number, canvasY: number, accuracyMeters?: number) => boolean;
}
