-- ============================================================================
-- MapaTecNM / ITSCe Interactive Campus Map
-- Migration 003: Multi-Tenant Campuses Architecture (`campuses` + `campus_id`)
-- ============================================================================
-- Idempotent migration: safe to run multiple times in Supabase SQL Editor.

BEGIN;

-- 1. Master campuses table
CREATE TABLE IF NOT EXISTS public.campuses (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  nombre text NOT NULL,
  nombre_corto text NOT NULL,
  plano_url text NOT NULL DEFAULT '/imagenes/mapa.webp',
  bounds_width integer NOT NULL DEFAULT 2350 CHECK (bounds_width > 0),
  bounds_height integer NOT NULL DEFAULT 1567 CHECK (bounds_height > 0),
  meters_per_pixel double precision NOT NULL DEFAULT 0.58 CHECK (meters_per_pixel > 0),
  center_lat double precision,
  center_lng double precision,
  activo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Seed default ITSCe campus
INSERT INTO public.campuses (
  id,
  slug,
  nombre,
  nombre_corto,
  plano_url,
  bounds_width,
  bounds_height,
  meters_per_pixel,
  activo
)
VALUES (
  'itsce',
  'itsce',
  'Instituto Tecnológico Superior de Centla',
  'ITSCe',
  '/imagenes/mapa.webp',
  2350,
  1567,
  0.58,
  true
)
ON CONFLICT (id) DO NOTHING;

-- Attach updated_at trigger if helper exists from migration 001
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc
    WHERE proname = 'set_updated_at'
      AND pronamespace = 'public'::regnamespace
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_campuses_updated_at'
  ) THEN
    CREATE TRIGGER trg_campuses_updated_at
      BEFORE UPDATE ON public.campuses
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  END IF;
END $$;

-- 2. Add campus_id column to existing spatial and directory tables
ALTER TABLE public.campus_nodes
  ADD COLUMN IF NOT EXISTS campus_id text NOT NULL DEFAULT 'itsce'
  REFERENCES public.campuses(id) ON DELETE CASCADE;

ALTER TABLE public.campus_edges
  ADD COLUMN IF NOT EXISTS campus_id text NOT NULL DEFAULT 'itsce'
  REFERENCES public.campuses(id) ON DELETE CASCADE;

ALTER TABLE public.building_profiles
  ADD COLUMN IF NOT EXISTS campus_id text NOT NULL DEFAULT 'itsce'
  REFERENCES public.campuses(id) ON DELETE CASCADE;

ALTER TABLE public.campus_offices
  ADD COLUMN IF NOT EXISTS campus_id text NOT NULL DEFAULT 'itsce'
  REFERENCES public.campuses(id) ON DELETE CASCADE;

ALTER TABLE public.gps_calibration_points
  ADD COLUMN IF NOT EXISTS campus_id text NOT NULL DEFAULT 'itsce'
  REFERENCES public.campuses(id) ON DELETE CASCADE;

-- Backfill safety in case any row exists with null/empty campus_id
UPDATE public.campus_nodes SET campus_id = 'itsce' WHERE campus_id IS NULL OR campus_id = '';
UPDATE public.campus_edges SET campus_id = 'itsce' WHERE campus_id IS NULL OR campus_id = '';
UPDATE public.building_profiles SET campus_id = 'itsce' WHERE campus_id IS NULL OR campus_id = '';
UPDATE public.campus_offices SET campus_id = 'itsce' WHERE campus_id IS NULL OR campus_id = '';
UPDATE public.gps_calibration_points SET campus_id = 'itsce' WHERE campus_id IS NULL OR campus_id = '';

-- 3. Replace global unique indexes with tenant-scoped composite unique indexes
DROP INDEX IF EXISTS public.campus_offices_nombre_uidx;
CREATE UNIQUE INDEX IF NOT EXISTS campus_offices_campus_nombre_uidx
  ON public.campus_offices (campus_id, lower(nombre));

DROP INDEX IF EXISTS public.gps_calibration_etiqueta_uidx;
CREATE UNIQUE INDEX IF NOT EXISTS gps_calibration_campus_etiqueta_uidx
  ON public.gps_calibration_points (campus_id, lower(etiqueta));

-- 4. Composite lookup indexes per tenant
CREATE INDEX IF NOT EXISTS idx_campus_nodes_campus_id ON public.campus_nodes (campus_id, id);
CREATE INDEX IF NOT EXISTS idx_campus_edges_campus_id ON public.campus_edges (campus_id, from_node, to_node);
CREATE INDEX IF NOT EXISTS idx_building_profiles_campus_id ON public.building_profiles (campus_id, node_id);
CREATE INDEX IF NOT EXISTS idx_campus_offices_campus_id ON public.campus_offices (campus_id, node_id);
CREATE INDEX IF NOT EXISTS idx_gps_calibration_campus_id ON public.gps_calibration_points (campus_id, activo);

-- 5. Enable RLS on public.campuses
ALTER TABLE public.campuses ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'campuses' AND policyname = 'Public read campuses'
  ) THEN
    CREATE POLICY "Public read campuses"
      ON public.campuses FOR SELECT
      TO anon, authenticated
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'campuses' AND policyname = 'Authenticated write campuses'
  ) THEN
    CREATE POLICY "Authenticated write campuses"
      ON public.campuses FOR ALL
      TO authenticated
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;

COMMIT;
