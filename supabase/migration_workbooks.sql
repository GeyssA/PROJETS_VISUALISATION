-- À exécuter une fois dans l'éditeur SQL Supabase (si la base existait avant cette fonctionnalité)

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
drop policy if exists "workbooks_all" on public.project_workbooks;
create policy "workbooks_all" on public.project_workbooks for all using (true) with check (true);
