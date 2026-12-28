-- Social feedback tables for approved Atlas templates. Apply separately; not deployed by this change.
create table if not exists public.atlas_template_likes (
  template_id uuid not null references public.atlas_server_templates(id) on delete cascade,
  user_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, template_id)
);
create table if not exists public.atlas_template_ratings (
  template_id uuid not null references public.atlas_server_templates(id) on delete cascade,
  user_id text not null,
  rating smallint not null check (rating between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, template_id)
);
create table if not exists public.atlas_template_comments (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.atlas_server_templates(id) on delete cascade,
  user_id text not null,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists atlas_template_likes_template_idx on public.atlas_template_likes(template_id);
create index if not exists atlas_template_ratings_template_idx on public.atlas_template_ratings(template_id);
create index if not exists atlas_template_comments_template_created_idx on public.atlas_template_comments(template_id, created_at desc);
alter table public.atlas_template_likes enable row level security;
alter table public.atlas_template_ratings enable row level security;
alter table public.atlas_template_comments enable row level security;
revoke all on public.atlas_template_likes, public.atlas_template_ratings, public.atlas_template_comments from public, anon, authenticated;
grant all on public.atlas_template_likes, public.atlas_template_ratings, public.atlas_template_comments to service_role;
