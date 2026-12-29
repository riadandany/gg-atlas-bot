-- Soft archive subscription codes without deleting rows or redemption history.
-- Apply only after atlas_account_subscriptions_migration.sql has been applied successfully.
-- Apply manually in the intended deployment window; this file is not executed by application code.
alter table public.atlas_subscription_codes
  add column if not exists deleted_at timestamptz;

comment on column public.atlas_subscription_codes.deleted_at is
  'Soft-archive timestamp; archived codes cannot be redeemed and redemption history remains intact.';

create or replace function public.atlas_redeem_user_subscription_code(p_code text, p_redeemed_by uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  v_hash text;
  v_code public.atlas_subscription_codes%rowtype;
  v_scope text;
  v_now timestamptz := now();
  v_start timestamptz;
  v_end timestamptz;
  v_crypto_schema text;
begin
  if p_code is null or p_redeemed_by is null then raise exception 'Invalid redemption input' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_redeemed_by::text,0));
  v_crypto_schema := (select n.nspname from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid=e.extnamespace where e.extname='pgcrypto');
  if v_crypto_schema is null then raise exception 'pgcrypto extension is not installed' using errcode='55000'; end if;
  execute format('select encode(%I.digest(convert_to($1,''UTF8''),''sha256''),''hex'')',v_crypto_schema) into v_hash using upper(regexp_replace(p_code,'[^A-Za-z0-9]','','g'));
  select * into v_code from public.atlas_subscription_codes where code_hash=v_hash for update;
  if not found then raise exception 'Invalid redemption code' using errcode='P0001'; end if;
  if v_code.deleted_at is not null or not v_code.is_active or v_now < v_code.valid_from or v_now >= v_code.valid_until or v_code.redeemed_count >= v_code.max_uses then
    raise exception 'Redemption code is inactive, outside its validity window, or exhausted' using errcode='P0001';
  end if;
  select scope into v_scope from public.atlas_subscription_plans where plan_key=v_code.plan_key and is_active;
  if v_scope is distinct from 'user' then raise exception 'Plan is not active or is not account-scoped' using errcode='22023'; end if;
  if exists(select 1 from public.atlas_user_subscription_redemptions where code_id=v_code.id and redeemed_by=p_redeemed_by) then
    raise exception 'Code has already been redeemed for this account' using errcode='23505';
  end if;
  select case when status='active' and ends_at>v_now and plan_key=v_code.plan_key then ends_at else v_now end
    into v_start from public.atlas_user_subscriptions where user_id=p_redeemed_by;
  v_start := coalesce(v_start,v_now);
  v_end := v_start + make_interval(days=>v_code.duration_days);
  insert into public.atlas_user_subscription_redemptions(code_id,redeemed_by,plan_key,starts_at,ends_at)
    values(v_code.id,p_redeemed_by,v_code.plan_key,v_start,v_end);
  insert into public.atlas_user_subscriptions(user_id,plan_key,status,starts_at,ends_at,source,updated_at)
    values(p_redeemed_by,v_code.plan_key,'active',v_start,v_end,'code',v_now)
    on conflict(user_id) do update set plan_key=excluded.plan_key,status='active',starts_at=excluded.starts_at,ends_at=excluded.ends_at,source='code',updated_at=v_now;
  update public.atlas_subscription_codes set redeemed_count=redeemed_count+1 where id=v_code.id;
  return jsonb_build_object('plan_key',v_code.plan_key,'starts_at',v_start,'ends_at',v_end);
end $$;

revoke all on function public.atlas_redeem_user_subscription_code(text,uuid) from public,anon,authenticated;
grant execute on function public.atlas_redeem_user_subscription_code(text,uuid) to service_role;
