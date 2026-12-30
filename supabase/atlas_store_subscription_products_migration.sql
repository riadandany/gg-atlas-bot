-- Allow direct store products that grant user subscriptions without altering existing rows.
-- Keep the existing three-argument cosmetic purchase RPC available during rolling deployments.
alter table public.atlas_store_products drop constraint if exists atlas_store_products_kind_check;
alter table public.atlas_store_products add constraint atlas_store_products_kind_check check (kind in ('cosmetic', 'subscription'));

create or replace function public.atlas_store_purchase(p_discord_id text, p_product_id uuid, p_idempotency_key text, p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  w public.atlas_store_wallets%rowtype;
  p public.atlas_store_products%rowtype;
  prior jsonb;
  result jsonb;
  next_balance bigint;
  v_plan_key text;
  v_duration_days integer;
  v_active_plan text;
  v_substart timestamptz;
  v_subend timestamptz;
begin
  if p_discord_id is null or p_discord_id !~ '^[0-9]{5,30}$' or p_product_id is null or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,128}$' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_discord_id, 0));
  select i.result into prior
    from public.atlas_store_idempotency as i
    where i.discord_id = p_discord_id and i.idempotency_key = p_idempotency_key and i.operation = 'purchase';
  if found then return prior; end if;

  select pr.* into p
    from public.atlas_store_products as pr
    where pr.id = p_product_id and pr.is_active and pr.is_visible and pr.kind in ('cosmetic', 'subscription')
    for share;
  if not found then raise exception 'product_unavailable' using errcode = 'P0001'; end if;

  if p.kind = 'subscription' then
    if p_user_id is null then raise exception 'subscription_requires_website_account' using errcode = 'P0001'; end if;
    if not exists (
      select 1 from public.atlas_discord_users as du
      where du.user_id = p_user_id and du.discord_id = p_discord_id
    ) then raise exception 'identity_mismatch' using errcode = '42501'; end if;
    v_plan_key := p.metadata ->> 'plan_key';
    v_duration_days := nullif(p.metadata ->> 'duration_days', '')::integer;
    if v_plan_key is null or v_duration_days is null or v_duration_days < 1 or v_duration_days > 3650 then
      raise exception 'product_unavailable' using errcode = 'P0001';
    end if;
    if not exists (
      select 1 from public.atlas_subscription_plans as sp
      where sp.plan_key = v_plan_key and sp.scope = 'user' and sp.is_active
    ) then raise exception 'subscription_plan_unavailable' using errcode = 'P0001'; end if;
  end if;

  insert into public.atlas_store_wallets(discord_id, balance) values (p_discord_id, 0)
    on conflict (discord_id) do nothing;
  select sw.* into w from public.atlas_store_wallets as sw where sw.discord_id = p_discord_id for update;
  if p.kind = 'cosmetic' and exists (
    select 1 from public.atlas_store_inventory as inv where inv.discord_id = p_discord_id and inv.product_id = p.id
  ) then raise exception 'already_owned' using errcode = 'P0001'; end if;
  if w.balance < p.price_credits then raise exception 'insufficient_credits' using errcode = 'P0001'; end if;

  next_balance := w.balance - p.price_credits;
  update public.atlas_store_wallets set balance = next_balance, updated_at = now() where discord_id = p_discord_id;
  if p.price_credits > 0 then
    insert into public.atlas_store_ledger(discord_id, delta, balance_after, reason, reference_id, idempotency_key)
      values (p_discord_id, -p.price_credits, next_balance, 'purchase', p.id::text, 'purchase:' || p_idempotency_key);
  end if;

  if p.kind = 'subscription' then
    perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
    select
      case when us.status = 'active' and us.ends_at > now() then us.plan_key else null end,
      case when us.status = 'active' and us.ends_at > now() and us.plan_key = v_plan_key then us.ends_at else now() end
      into v_active_plan, v_substart
      from public.atlas_user_subscriptions as us
      where us.user_id = p_user_id
      for update;
    if v_active_plan is not null and v_active_plan <> v_plan_key then
      raise exception 'active_subscription_conflict' using errcode = 'P0001';
    end if;
    v_substart := coalesce(v_substart, now());
    v_subend := v_substart + make_interval(days => v_duration_days);
    insert into public.atlas_user_subscriptions(user_id, plan_key, status, starts_at, ends_at, source, updated_at)
      values (p_user_id, v_plan_key, 'active', v_substart, v_subend, 'store_product', now())
      on conflict (user_id) do update set plan_key = excluded.plan_key, status = 'active', starts_at = excluded.starts_at,
        ends_at = excluded.ends_at, source = 'store_product', updated_at = now();
    result := jsonb_build_object('product_id', p.id, 'balance', next_balance, 'plan_key', v_plan_key, 'starts_at', v_substart, 'ends_at', v_subend);
  else
    insert into public.atlas_store_inventory(discord_id, product_id, source) values (p_discord_id, p.id, 'purchase');
    result := jsonb_build_object('product_id', p.id, 'balance', next_balance, 'owned', true);
  end if;

  insert into public.atlas_store_idempotency(discord_id, idempotency_key, operation, result, created_at)
    values (p_discord_id, p_idempotency_key, 'purchase', result, now());
  return result;
end $$;

-- The website now calls the explicit four-argument signature. Do not revoke the legacy
-- three-argument cosmetic function: old application instances may still use it briefly.
revoke all on function public.atlas_store_purchase(text, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.atlas_store_purchase(text, uuid, text, uuid) to service_role;
