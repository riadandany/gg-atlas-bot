-- ATLAS: enable secure re-copying of newly generated subscription codes.
-- Additive and rerunnable. Existing code hashes cannot be reversed, so legacy rows stay NULL.
alter table if exists public.atlas_subscription_codes
  add column if not exists code_ciphertext text;

comment on column public.atlas_subscription_codes.code_ciphertext is
  'AES-256-GCM ciphertext for owner-authorized re-copy; encrypted server-side using a key derived from the existing SUPABASE_SERVICE_ROLE_KEY.';
