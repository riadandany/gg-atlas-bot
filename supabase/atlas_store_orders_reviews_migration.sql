-- Orders/reviews start at migration time. Deliberately no historical backfill from the credits ledger.
create table if not exists public.atlas_store_orders (
  discord_id text not null check (discord_id ~ '^[0-9]{5,30}$'),
  idempotency_key text not null,
  product_id uuid not null,
  product_name text not null,
  product_slug text not null,
  product_kind text not null check (product_kind in ('cosmetic','subscription')),
  price_credits bigint not null check (price_credits >= 0),
  reference text not null,
  purchase_result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  primary key (discord_id, idempotency_key)
);
create index if not exists atlas_store_orders_user_idx on public.atlas_store_orders(discord_id, created_at desc);
alter table public.atlas_store_orders enable row level security;
revoke all on public.atlas_store_orders from public, anon, authenticated;
grant select, insert, update, delete on public.atlas_store_orders to service_role;

create or replace function public.atlas_store_record_purchase_order()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare p public.atlas_store_products%rowtype; v_product_id uuid;
begin
  if new.operation <> 'purchase' then return new; end if;
  begin v_product_id := nullif(new.result->>'product_id','')::uuid;
  exception when others then return new; end;
  if v_product_id is null then return new; end if;
  select * into p from public.atlas_store_products where id=v_product_id;
  if not found then return new; end if;
  insert into public.atlas_store_orders(discord_id,idempotency_key,product_id,product_name,product_slug,product_kind,price_credits,reference,purchase_result,created_at)
  values(new.discord_id,new.idempotency_key,p.id,p.name,p.slug,p.kind,p.price_credits,'purchase:'||new.discord_id||':'||new.idempotency_key,new.result,new.created_at)
  on conflict(discord_id,idempotency_key) do nothing;
  return new;
end $$;
drop trigger if exists atlas_store_purchase_order_after_insert on public.atlas_store_idempotency;
create trigger atlas_store_purchase_order_after_insert after insert on public.atlas_store_idempotency
for each row execute function public.atlas_store_record_purchase_order();

create table if not exists public.atlas_store_reviews (
  discord_id text not null check (discord_id ~ '^[0-9]{5,30}$'),
  product_id uuid not null references public.atlas_store_products(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text not null default '' check (length(comment) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (discord_id,product_id)
);
create index if not exists atlas_store_reviews_product_idx on public.atlas_store_reviews(product_id,created_at desc);
alter table public.atlas_store_reviews enable row level security;
revoke all on public.atlas_store_reviews from public, anon, authenticated;
grant select, insert, update, delete on public.atlas_store_reviews to service_role;

create or replace function public.atlas_store_submit_review(p_user_id uuid,p_discord_id text,p_product_id uuid,p_rating integer,p_comment text)
returns public.atlas_store_reviews language plpgsql security definer set search_path=pg_catalog,public as $$
declare result public.atlas_store_reviews%rowtype;
begin
  if p_user_id is null or p_discord_id is null or p_discord_id !~ '^[0-9]{5,30}$' or p_product_id is null or p_rating is null or p_rating not between 1 and 5 or p_comment is null or length(p_comment)>500 then
    raise exception 'invalid_input' using errcode='22023';
  end if;
  if not exists(select 1 from public.atlas_discord_users where user_id=p_user_id and discord_id=p_discord_id) then
    raise exception 'identity_mismatch' using errcode='42501';
  end if;
  if not exists(select 1 from public.atlas_store_orders where discord_id=p_discord_id and product_id=p_product_id) then
    raise exception 'purchase_required' using errcode='42501';
  end if;
  insert into public.atlas_store_reviews(discord_id,product_id,rating,comment)
  values(p_discord_id,p_product_id,p_rating,p_comment)
  on conflict(discord_id,product_id) do update set rating=excluded.rating,comment=excluded.comment,updated_at=now()
  returning * into result;
  return result;
end $$;
revoke all on function public.atlas_store_submit_review(uuid,text,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.atlas_store_submit_review(uuid,text,uuid,integer,text) to service_role;
