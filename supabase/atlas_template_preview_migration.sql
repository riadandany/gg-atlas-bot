-- Optional user-provided preview banners and admin-managed template categories.
-- Safe for existing rows: templates receive the general category and no banner by default.
alter table public.atlas_server_templates
  add column if not exists category text not null default 'عام',
  add column if not exists banner_url text;

alter table public.atlas_server_templates
  add constraint atlas_server_templates_category_length_check
  check (char_length(category) between 1 and 50) not valid;

alter table public.atlas_server_templates
  add constraint atlas_server_templates_banner_https_check
  check (banner_url is null or (banner_url ~ '^https://' and char_length(banner_url) <= 1000)) not valid;

alter table public.atlas_server_templates
  validate constraint atlas_server_templates_category_length_check;

alter table public.atlas_server_templates
  validate constraint atlas_server_templates_banner_https_check;
