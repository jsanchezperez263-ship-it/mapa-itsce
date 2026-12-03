import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** Esquema relacional tipado de las tablas públicas en Supabase. */
export type CampusNodeRow = {
  id: string;
  x: number | string;
  y: number | string;
  tipo: 'edificio' | 'cruce';
  nombre: string;
  codigo: string | null;
  terminal: boolean;
  updated_at: string;
};

export type CampusEdgeRow = {
  id: string;
  from_node: string;
  to_node: string;
  peso: number | string | null;
  bidireccional: boolean;
  activa: boolean;
};

export type BuildingProfileRow = {
  node_id: string;
  descripcion: string;
  horario: string;
  responsable: string | null;
  imagen_url: string | null;
  tags: string[];
  updated_at: string;
};

export type CampusOfficeRow = {
  id: string;
  node_id: string | null;
  nombre: string;
  piso_o_ubicacion: string | null;
  horario: string | null;
  tramites: string[];
  keywords: string[];
  activa: boolean;
  updated_at: string;
};

export type GpsCalibrationPointRow = {
  id: string;
  etiqueta: string;
  lat: number;
  lng: number;
  canvas_x: number | string;
  canvas_y: number | string;
  activo: boolean;
};

export type Database = {
  public: {
    Tables: {
      campus_nodes: {
        Row: CampusNodeRow;
        Insert: Omit<CampusNodeRow, 'updated_at'> & { updated_at?: string };
        Update: Partial<Omit<CampusNodeRow, 'id'>>;
        Relationships: [];
      };
      campus_edges: {
        Row: CampusEdgeRow;
        Insert: Omit<CampusEdgeRow, 'id'> & { id?: string };
        Update: Partial<Omit<CampusEdgeRow, 'id'>>;
        Relationships: [];
      };
      building_profiles: {
        Row: BuildingProfileRow;
        Insert: Omit<BuildingProfileRow, 'updated_at'> & { updated_at?: string };
        Update: Partial<Omit<BuildingProfileRow, 'node_id'>>;
        Relationships: [];
      };
      campus_offices: {
        Row: CampusOfficeRow;
        Insert: Omit<CampusOfficeRow, 'id' | 'updated_at'> & { id?: string; updated_at?: string };
        Update: Partial<Omit<CampusOfficeRow, 'id'>>;
        Relationships: [];
      };
      gps_calibration_points: {
        Row: GpsCalibrationPointRow;
        Insert: Omit<GpsCalibrationPointRow, 'id'> & { id?: string };
        Update: Partial<Omit<GpsCalibrationPointRow, 'id'>>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

function crearCliente(): SupabaseClient<Database> | null {
  if (!url || !anonKey) return null;
  try {
    return createClient<Database>(url, anonKey, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
  } catch {
    return null;
  }
}

/** Cliente tipado de Supabase, o `null` cuando faltan las variables `VITE_SUPABASE_*`. */
export const supabase: SupabaseClient<Database> | null = crearCliente();
