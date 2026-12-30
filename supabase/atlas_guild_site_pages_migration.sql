create table if not exists public.atlas_guild_site_pages (
  guild_id text primary key check (guild_id ~ '^[0-9]{17,20}$'),
  slug text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{1,30}[a-z0-9])?$'),
  is_published boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  updated_by text not null check (updated_by ~ '^[0-9]{17,20}$'),
  updated_at timestamptz not null default now()
);

create index if not exists atlas_guild_site_pages_published_slug
  on public.atlas_guild_site_pages (slug)
  where is_published = true;

alter table public.atlas_guild_site_pages enable row level security;
revoke all on public.atlas_guild_site_pages from anon, authenticated;
grant all on public.atlas_guild_site_pages to service_role;

create or replace function public.atlas_guild_site_pages_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists atlas_guild_site_pages_updated_at on public.atlas_guild_site_pages;
create trigger atlas_guild_site_pages_updated_at
before update on public.atlas_guild_site_pages
for each row execute function public.atlas_guild_site_pages_set_updated_at();
