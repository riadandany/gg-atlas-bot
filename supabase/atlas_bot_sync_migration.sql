create table if not exists public.atlas_bot_guilds (
  guild_id text primary key,
  channels jsonb not null default '[]', roles jsonb not null default '[]',
  current jsonb not null default '{}', pending jsonb not null default '{}',
  version integer not null default 0, applied_version integer not null default 0,
  seen_at timestamptz not null default now()
);
alter table public.atlas_bot_guilds enable row level security;
revoke all on public.atlas_bot_guilds from anon, authenticated;
grant all on public.atlas_bot_guilds to service_role;
