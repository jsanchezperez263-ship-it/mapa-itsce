-- ITSCe · Esquema inicial. Ejecutar en el SQL Editor de Supabase o con `supabase db push`.
-- Lectura pública (anon + authenticated); escritura solo para usuarios autenticados.

create extension if not exists pgcrypto;

-- Mantiene updated_at automáticamente
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

/* ---------- Nodos del grafo ---------- */
create table if not exists public.campus_nodes (
  id         text primary key,
  x          numeric not null,
  y          numeric not null,
  tipo       text not null check (tipo in ('edificio', 'cruce')),
  nombre     text not null default '',
  codigo     text,
  terminal   boolean not null default false,
  updated_at timestamptz not null default now(),
  -- los edificios deben tener nombre
  constraint campus_nodes_edificio_nombre check (tipo <> 'edificio' or length(btrim(nombre)) > 0)
);
create index if not exists campus_nodes_tipo_idx on public.campus_nodes (tipo);

/* ---------- Aristas ---------- */
create table if not exists public.campus_edges (
  id            uuid primary key default gen_random_uuid(),
  from_node     text not null references public.campus_nodes (id) on delete cascade,
  to_node       text not null references public.campus_nodes (id) on delete cascade,
  peso          numeric check (peso is null or peso >= 0),
  bidireccional boolean not null default true,
  activa        boolean not null default true,
  constraint campus_edges_no_self_loop check (from_node <> to_node)
);
-- una sola arista por par dirigido (idempotencia del seed)
create unique index if not exists campus_edges_pair_uidx on public.campus_edges (from_node, to_node);
create index if not exists campus_edges_to_idx on public.campus_edges (to_node);
create index if not exists campus_edges_activa_idx on public.campus_edges (activa) where activa;

/* ---------- Ficha técnica por edificio/área ---------- */
create table if not exists public.building_profiles (
  node_id     text primary key references public.campus_nodes (id) on delete cascade,
  descripcion text not null default '',
  horario     text not null default '',
  responsable text,
  imagen_url  text,
  tags        text[] not null default '{}',
  updated_at  timestamptz not null default now()
);
create index if not exists building_profiles_tags_idx on public.building_profiles using gin (tags);

/* ---------- Oficinas y trámites (reubicables cambiando node_id) ---------- */
create table if not exists public.campus_offices (
  id               uuid primary key default gen_random_uuid(),
  node_id          text references public.campus_nodes (id) on delete set null,
  nombre           text not null,
  piso_o_ubicacion text,
  horario          text,
  tramites         text[] not null default '{}',
  keywords         text[] not null default '{}',
  activa           boolean not null default true,
  updated_at       timestamptz not null default now()
);
create unique index if not exists campus_offices_nombre_uidx on public.campus_offices (lower(nombre));
create index if not exists campus_offices_node_idx on public.campus_offices (node_id);
create index if not exists campus_offices_keywords_idx on public.campus_offices using gin (keywords);
create index if not exists campus_offices_tramites_idx on public.campus_offices using gin (tramites);

/* ---------- Calibración GPS ---------- */
create table if not exists public.gps_calibration_points (
  id       uuid primary key default gen_random_uuid(),
  etiqueta text not null,
  lat      double precision not null check (lat between -90 and 90),
  lng      double precision not null check (lng between -180 and 180),
  canvas_x numeric not null,
  canvas_y numeric not null,
  activo   boolean not null default true
);
create unique index if not exists gps_calibration_etiqueta_uidx on public.gps_calibration_points (lower(etiqueta));

/* ---------- Triggers updated_at ---------- */
drop trigger if exists trg_campus_nodes_updated on public.campus_nodes;
create trigger trg_campus_nodes_updated before update on public.campus_nodes
  for each row execute function public.set_updated_at();
drop trigger if exists trg_building_profiles_updated on public.building_profiles;
create trigger trg_building_profiles_updated before update on public.building_profiles
  for each row execute function public.set_updated_at();
drop trigger if exists trg_campus_offices_updated on public.campus_offices;
create trigger trg_campus_offices_updated before update on public.campus_offices
  for each row execute function public.set_updated_at();

/* ---------- Row Level Security ---------- */
alter table public.campus_nodes            enable row level security;
alter table public.campus_edges            enable row level security;
alter table public.building_profiles       enable row level security;
alter table public.campus_offices          enable row level security;
alter table public.gps_calibration_points  enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array['campus_nodes', 'campus_edges', 'building_profiles', 'campus_offices', 'gps_calibration_points']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_select_public', t);
    execute format('create policy %I on public.%I for select to anon, authenticated using (true)', t || '_select_public', t);

    execute format('drop policy if exists %I on public.%I', t || '_insert_auth', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (true)', t || '_insert_auth', t);

    execute format('drop policy if exists %I on public.%I', t || '_update_auth', t);
    execute format('create policy %I on public.%I for update to authenticated using (true) with check (true)', t || '_update_auth', t);

    execute format('drop policy if exists %I on public.%I', t || '_delete_auth', t);
    execute format('create policy %I on public.%I for delete to authenticated using (true)', t || '_delete_auth', t);

    -- privilegios mínimos: anon solo lee
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select on public.%I to anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end;
$$;
