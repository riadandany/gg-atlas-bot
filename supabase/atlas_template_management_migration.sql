-- User-managed template metadata and public visibility. Apply manually after review.
alter table public.atlas_server_templates
  add column if not exists tags text[] not null default '{}',
  add column if not exists is_visible boolean not null default true;

create index if not exists atlas_server_templates_owner_created_idx
  on public.atlas_server_templates(submitted_by, created_at desc);
