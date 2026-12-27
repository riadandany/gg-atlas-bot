create table if not exists public.atlas_server_templates (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title text not null,
  description text not null default '',
  status text not null default 'pending' check (status in ('pending','approved')),
  submitted_by text not null,
  created_at timestamptz not null default now()
);
alter table public.atlas_server_templates enable row level security;
grant all on public.atlas_server_templates to service_role;
