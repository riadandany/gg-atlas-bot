-- ATLAS phase 9: unified team operations. Apply manually only after review at rollout.
-- This additive table is independent from public team-member profile data.
create table if not exists public.atlas_team_operations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('task', 'meeting', 'goal')),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  owner text check (owner is null or char_length(btrim(owner)) between 1 and 100),
  due_at timestamptz,
  status text not null default 'planned' check (status in ('planned', 'in_progress', 'completed', 'cancelled')),
  progress integer not null default 0 check (progress between 0 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists atlas_team_operations_due on public.atlas_team_operations (due_at asc nulls last, created_at desc);

create or replace function public.atlas_team_operations_touch_updated_at()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists atlas_team_operations_touch_updated_at on public.atlas_team_operations;
create trigger atlas_team_operations_touch_updated_at
  before update on public.atlas_team_operations
  for each row execute function public.atlas_team_operations_touch_updated_at();

alter table public.atlas_team_operations enable row level security;
revoke all on public.atlas_team_operations from anon, authenticated;
grant select, insert, update, delete on public.atlas_team_operations to service_role;
