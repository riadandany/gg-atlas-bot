-- ATLAS plan descriptions. Additive, idempotent, and preserves existing plan data.
-- Run in the Supabase SQL Editor before deploying the matching API/UI change.
alter table public.atlas_subscription_plans
  add column if not exists description text not null default '';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.atlas_subscription_plans'::regclass
      and conname = 'atlas_subscription_plans_description_length_check'
  ) then
    alter table public.atlas_subscription_plans
      add constraint atlas_subscription_plans_description_length_check
      check (length(description) <= 500);
  end if;
end $$;

-- Existing RLS and grants are unchanged; the trusted service_role remains the only
-- application role allowed to read/write plan rows.
