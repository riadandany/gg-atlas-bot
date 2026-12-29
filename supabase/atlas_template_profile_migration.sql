-- Template card images and user-to-user follows for the ATLAS template community.
alter table public.atlas_server_templates
  add column if not exists preview_image_url text;

alter table public.atlas_server_templates
  add constraint atlas_server_templates_preview_image_https_check
  check (preview_image_url is null or (preview_image_url ~ '^https://' and char_length(preview_image_url) <= 1000)) not valid;
alter table public.atlas_server_templates
  validate constraint atlas_server_templates_preview_image_https_check;

create table if not exists public.atlas_template_follows (
  follower_id text not null,
  followed_id text not null,
  created_at timestamptz not null default now(),
  primary key (follower_id, followed_id),
  constraint atlas_template_follows_not_self_check check (follower_id <> followed_id)
);
create index if not exists atlas_template_follows_followed_idx
  on public.atlas_template_follows(followed_id, created_at desc);
alter table public.atlas_template_follows enable row level security;
revoke all on public.atlas_template_follows from public, anon, authenticated;
grant all on public.atlas_template_follows to service_role;
