-- Schéma Supabase — Prévisions par projet et par année
-- Exécuter dans l'éditeur SQL du projet Supabase

create extension if not exists "pgcrypto";

-- Projets (ex. FV_2026_GENETIQUE CRAPAUD VERT)
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);

-- Une ligne par projet × année
create table if not exists public.project_forecasts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  year integer not null check (year >= 2000 and year <= 2100),
  total_days_global numeric(10, 2),
  -- Reports (jours non consommés reportés depuis l'année précédente)
  carry_over_days numeric(10, 2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, year)
);

-- Jours prévus par mission / action (par année)
create table if not exists public.forecast_missions (
  id uuid primary key default gen_random_uuid(),
  forecast_id uuid not null references public.project_forecasts(id) on delete cascade,
  mission_name text not null,
  days_planned numeric(10, 2) not null default 0 check (days_planned >= 0),
  unique (forecast_id, mission_name)
);

-- Jours prévus par collaborateur (uniquement pour l'année concernée)
create table if not exists public.forecast_collaborators (
  id uuid primary key default gen_random_uuid(),
  forecast_id uuid not null references public.project_forecasts(id) on delete cascade,
  collaborator_name text not null,
  days_planned numeric(10, 2) not null default 0 check (days_planned >= 0),
  unique (forecast_id, collaborator_name)
);

create index if not exists idx_project_forecasts_project on public.project_forecasts(project_id);
create index if not exists idx_forecast_missions_forecast on public.forecast_missions(forecast_id);
create index if not exists idx_forecast_collaborators_forecast on public.forecast_collaborators(forecast_id);

-- Export Eurécia (réalisé) + métadonnées fiche — synchronisation multi-postes / GitHub Pages
create table if not exists public.project_workbooks (
  project_id uuid primary key references public.projects(id) on delete cascade,
  slug text not null,
  file_name text,
  imported_at timestamptz not null default now(),
  project_start date,
  project_end date,
  forecast_year integer,
  extra_years integer[] not null default array[]::integer[],
  rows jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_project_workbooks_slug on public.project_workbooks(slug);

drop trigger if exists trg_project_workbooks_updated on public.project_workbooks;
create trigger trg_project_workbooks_updated
  before update on public.project_workbooks
  for each row execute function public.set_updated_at();

alter table public.project_workbooks enable row level security;
create policy "workbooks_all" on public.project_workbooks for all using (true) with check (true);

-- Mise à jour automatique de updated_at
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_project_forecasts_updated on public.project_forecasts;
create trigger trg_project_forecasts_updated
  before update on public.project_forecasts
  for each row execute function public.set_updated_at();

-- RLS : lecture/écriture pour utilisateurs authentifiés (ajuster selon votre politique)
alter table public.projects enable row level security;
alter table public.project_forecasts enable row level security;
alter table public.forecast_missions enable row level security;
alter table public.forecast_collaborators enable row level security;

-- Politique permissive pour démarrage (clé anon) — à restreindre en production
create policy "projects_all" on public.projects for all using (true) with check (true);
create policy "forecasts_all" on public.project_forecasts for all using (true) with check (true);
create policy "missions_all" on public.forecast_missions for all using (true) with check (true);
create policy "collabs_all" on public.forecast_collaborators for all using (true) with check (true);

-- Vue pratique pour l'application
create or replace view public.v_project_forecasts_full as
select
  p.id as project_id,
  p.name as project_name,
  pf.id as forecast_id,
  pf.year,
  pf.total_days_global,
  pf.carry_over_days,
  coalesce(
    json_agg(
      distinct jsonb_build_object('mission_name', fm.mission_name, 'days_planned', fm.days_planned)
    ) filter (where fm.id is not null),
    '[]'::json
  ) as missions,
  coalesce(
    json_agg(
      distinct jsonb_build_object('collaborator_name', fc.collaborator_name, 'days_planned', fc.days_planned)
    ) filter (where fc.id is not null),
    '[]'::json
  ) as collaborators
from public.projects p
join public.project_forecasts pf on pf.project_id = p.id
left join public.forecast_missions fm on fm.forecast_id = pf.id
left join public.forecast_collaborators fc on fc.forecast_id = pf.id
group by p.id, p.name, pf.id, pf.year, pf.total_days_global, pf.carry_over_days;
