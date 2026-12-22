-- ATLAS API permissions repair (safe to rerun; grants only, no data changes)
-- Run this in the SQL Editor of the exact Supabase project used by Vercel.
-- Public roles can read only public settings and active features (RLS policies still apply).
-- The server-only service_role can operate the four ATLAS tables; never expose its key in the browser.

grant usage on schema public to anon, authenticated, service_role;

grant select on table public.site_settings, public.features to anon, authenticated;

grant select, insert, update, delete
  on table public.site_settings, public.features, public.admin_users, public.audit_logs
  to service_role;

do $$
declare
  audit_sequence text;
begin
  audit_sequence := pg_get_serial_sequence('public.audit_logs', 'id');
  if audit_sequence is not null then
    execute format('grant usage, select on sequence %s to service_role', audit_sequence::regclass);
  end if;
end $$;
