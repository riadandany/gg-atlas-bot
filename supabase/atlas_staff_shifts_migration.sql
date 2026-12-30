-- ATLAS staff-shift foundation. Additive only; apply manually after review at the final rollout.
-- The website and bot use the existing Supabase/Postgres project as the shared source of truth.

create table if not exists public.atlas_staff_shift_settings (
  guild_id text primary key check (guild_id ~ '^[0-9]{17,20}$'),
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
  revision bigint not null default 0 check (revision >= 0),
  updated_by_discord_id text check (updated_by_discord_id is null or updated_by_discord_id ~ '^[0-9]{17,20}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- First observation of a staff member is preserved separately from their first shift,
-- so later reports can distinguish team tenure from time actually worked.
create table if not exists public.atlas_staff_shift_members (
  guild_id text not null check (guild_id ~ '^[0-9]{17,20}$'),
  user_id text not null check (user_id ~ '^[0-9]{17,20}$'),
  staff_since timestamptz not null default now(),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (guild_id, user_id)
);

create table if not exists public.atlas_staff_shift_sessions (
  id uuid primary key default gen_random_uuid(),
  guild_id text not null check (guild_id ~ '^[0-9]{17,20}$'),
  user_id text not null check (user_id ~ '^[0-9]{17,20}$'),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  status text not null default 'active' check (status in ('active', 'completed', 'auto_ended', 'admin_ended', 'interrupted')),
  end_reason text check (end_reason is null or char_length(end_reason) <= 80),
  ended_by_discord_id text check (ended_by_discord_id is null or ended_by_discord_id ~ '^[0-9]{17,20}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, guild_id, user_id),
  check (ended_at is null or ended_at >= started_at),
  check ((status = 'active' and ended_at is null) or (status <> 'active' and ended_at is not null))
);

-- A partial unique index is the final guard against duplicate active shifts,
-- even when two command requests race.
create unique index if not exists atlas_staff_shift_one_active_per_member
  on public.atlas_staff_shift_sessions (guild_id, user_id)
  where status = 'active' and ended_at is null;
create index if not exists atlas_staff_shift_sessions_guild_started
  on public.atlas_staff_shift_sessions (guild_id, started_at desc);
create index if not exists atlas_staff_shift_sessions_member_started
  on public.atlas_staff_shift_sessions (guild_id, user_id, started_at desc);

create table if not exists public.atlas_staff_shift_afk_periods (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null,
  guild_id text not null check (guild_id ~ '^[0-9]{17,20}$'),
  user_id text not null check (user_id ~ '^[0-9]{17,20}$'),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  end_reason text check (end_reason is null or end_reason in ('returned', 'timeout', 'shift_ended', 'admin_ended')),
  created_at timestamptz not null default now(),
  check (ended_at is null or ended_at >= started_at),
  constraint atlas_staff_shift_afk_parent
    foreign key (shift_id, guild_id, user_id)
    references public.atlas_staff_shift_sessions (id, guild_id, user_id)
    on delete restrict
);
create unique index if not exists atlas_staff_shift_one_open_afk_per_shift
  on public.atlas_staff_shift_afk_periods (shift_id)
  where ended_at is null;
create index if not exists atlas_staff_shift_afk_member_started
  on public.atlas_staff_shift_afk_periods (guild_id, user_id, started_at desc);

create table if not exists public.atlas_staff_shift_events (
  id uuid primary key default gen_random_uuid(),
  guild_id text not null check (guild_id ~ '^[0-9]{17,20}$'),
  event_key text not null check (char_length(event_key) between 8 and 100),
  event_type text not null check (event_type in (
    'settings_updated', 'shift_started', 'shift_ended', 'shift_auto_ended',
    'shift_admin_ended', 'afk_started', 'afk_ended', 'afk_timeout', 'member_updated'
  )),
  shift_id uuid,
  actor_user_id text check (actor_user_id is null or actor_user_id ~ '^[0-9]{17,20}$'),
  subject_user_id text check (subject_user_id is null or subject_user_id ~ '^[0-9]{17,20}$'),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  occurred_at timestamptz not null default now(),
  unique (guild_id, event_key),
  constraint atlas_staff_shift_event_parent
    foreign key (shift_id, guild_id, subject_user_id)
    references public.atlas_staff_shift_sessions (id, guild_id, user_id)
    on delete restrict
);
create index if not exists atlas_staff_shift_events_guild_time
  on public.atlas_staff_shift_events (guild_id, occurred_at desc);
create index if not exists atlas_staff_shift_events_member_time
  on public.atlas_staff_shift_events (guild_id, subject_user_id, occurred_at desc);

-- Configuration writes are optimistic and audited atomically. A stale dashboard tab
-- cannot silently overwrite a newer revision; the unique event key makes retries safe.
create or replace function public.atlas_save_staff_shift_settings(
  p_guild_id text,
  p_config jsonb,
  p_actor_discord_id text,
  p_expected_revision bigint,
  p_event_key text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_current public.atlas_staff_shift_settings%rowtype;
  v_prior_event public.atlas_staff_shift_events%rowtype;
begin
  if p_guild_id is null or p_guild_id !~ '^[0-9]{17,20}$'
     or p_actor_discord_id is null or p_actor_discord_id !~ '^[0-9]{17,20}$'
     or p_expected_revision is null or p_expected_revision < 0
     or p_event_key is null or char_length(p_event_key) < 8 or char_length(p_event_key) > 100
     or p_config is null or jsonb_typeof(p_config) <> 'object' then
    raise exception 'invalid shift settings request' using errcode = '22023';
  end if;

  select * into v_prior_event
    from public.atlas_staff_shift_events
    where guild_id = p_guild_id and event_key = p_event_key;
  if found then
    select * into v_current from public.atlas_staff_shift_settings where guild_id = p_guild_id;
    if not found then
      raise exception 'settings row missing for duplicate event' using errcode = '40001';
    end if;
    return jsonb_build_object('guild_id', v_current.guild_id, 'config', v_current.config,
      'revision', v_current.revision, 'updated_at', v_current.updated_at, 'duplicate', true);
  end if;

  select * into v_current
    from public.atlas_staff_shift_settings
    where guild_id = p_guild_id
    for update;

  if not found then
    if p_expected_revision <> 0 then
      raise exception 'shift settings revision conflict' using errcode = '40001';
    end if;
    insert into public.atlas_staff_shift_settings
      (guild_id, config, revision, updated_by_discord_id)
    values (p_guild_id, p_config, 1, p_actor_discord_id)
    on conflict (guild_id) do nothing
    returning * into v_current;
    if not found then
      select * into v_prior_event
        from public.atlas_staff_shift_events
        where guild_id = p_guild_id and event_key = p_event_key;
      if found then
        select * into v_current from public.atlas_staff_shift_settings where guild_id = p_guild_id;
        return jsonb_build_object('guild_id', v_current.guild_id, 'config', v_current.config,
          'revision', v_current.revision, 'updated_at', v_current.updated_at, 'duplicate', true);
      end if;
      raise exception 'shift settings revision conflict' using errcode = '40001';
    end if;
  else
    if v_current.revision <> p_expected_revision then
      -- Another identical request may have committed while this request waited for the row lock.
      select * into v_prior_event
        from public.atlas_staff_shift_events
        where guild_id = p_guild_id and event_key = p_event_key;
      if found then
        select * into v_current from public.atlas_staff_shift_settings where guild_id = p_guild_id;
        return jsonb_build_object('guild_id', v_current.guild_id, 'config', v_current.config,
          'revision', v_current.revision, 'updated_at', v_current.updated_at, 'duplicate', true);
      end if;
      raise exception 'shift settings revision conflict' using errcode = '40001';
    end if;
    update public.atlas_staff_shift_settings
      set config = p_config, revision = revision + 1,
          updated_by_discord_id = p_actor_discord_id, updated_at = now()
      where guild_id = p_guild_id
      returning * into v_current;
  end if;

  insert into public.atlas_staff_shift_events
    (guild_id, event_key, event_type, actor_user_id, details)
  values
    (p_guild_id, p_event_key, 'settings_updated', p_actor_discord_id,
     jsonb_build_object('revision', v_current.revision));

  return jsonb_build_object('guild_id', v_current.guild_id, 'config', v_current.config,
    'revision', v_current.revision, 'updated_at', v_current.updated_at, 'duplicate', false);
end;
$$;

alter table public.atlas_staff_shift_settings enable row level security;
alter table public.atlas_staff_shift_members enable row level security;
alter table public.atlas_staff_shift_sessions enable row level security;
alter table public.atlas_staff_shift_afk_periods enable row level security;
alter table public.atlas_staff_shift_events enable row level security;

revoke all on public.atlas_staff_shift_settings, public.atlas_staff_shift_members,
  public.atlas_staff_shift_sessions, public.atlas_staff_shift_afk_periods,
  public.atlas_staff_shift_events from anon, authenticated;
grant select, insert, update, delete on public.atlas_staff_shift_settings,
  public.atlas_staff_shift_members, public.atlas_staff_shift_sessions,
  public.atlas_staff_shift_afk_periods, public.atlas_staff_shift_events to service_role;
revoke all on function public.atlas_save_staff_shift_settings(text, jsonb, text, bigint, text)
  from public, anon, authenticated;
grant execute on function public.atlas_save_staff_shift_settings(text, jsonb, text, bigint, text)
  to service_role;


-- Runtime state: remember whether ATLAS itself granted the configured role so it
-- never removes a role that was already present before a shift began.
alter table public.atlas_staff_shift_sessions
  add column if not exists shift_role_owned boolean not null default false;
alter table public.atlas_staff_shift_sessions
  add column if not exists shift_role_id text check (shift_role_id is null or shift_role_id ~ '^[0-9]{17,20}$');

create or replace function public.atlas_staff_shift_action(
  p_guild_id text,
  p_user_id text,
  p_actor_id text,
  p_action text,
  p_event_key text,
  p_role_owned boolean default false,
  p_role_id text default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_settings public.atlas_staff_shift_settings%rowtype;
  v_shift public.atlas_staff_shift_sessions%rowtype;
  v_afk public.atlas_staff_shift_afk_periods%rowtype;
  v_prior public.atlas_staff_shift_events%rowtype;
  v_now timestamptz := clock_timestamp();
  v_event text;
  v_afk_seconds numeric := 0;
  v_work_seconds numeric := 0;
begin
  if p_guild_id !~ '^[0-9]{17,20}$' or p_user_id !~ '^[0-9]{17,20}$'
     or p_actor_id !~ '^[0-9]{17,20}$' or p_action not in ('start','end','admin_end','afk_start','afk_end','auto_end','afk_timeout')
     or p_event_key is null or char_length(p_event_key) < 8 or char_length(p_event_key) > 100
     or (p_role_id is not null and p_role_id !~ '^[0-9]{17,20}$') then
    raise exception 'invalid shift action' using errcode = '22023';
  end if;
  select * into v_settings from public.atlas_staff_shift_settings where guild_id=p_guild_id for share;
  if not found or coalesce((v_settings.config->>'enabled')::boolean,false) is false then
    raise exception 'staff shifts are disabled' using errcode = '42501';
  end if;
  select * into v_prior from public.atlas_staff_shift_events where guild_id=p_guild_id and event_key=p_event_key;
  if found then
    select * into v_shift from public.atlas_staff_shift_sessions where id=v_prior.shift_id;
    return jsonb_build_object('ok',true,'duplicate',true,'shift_id',v_shift.id,'role_owned',v_shift.shift_role_owned,
      'role_id',v_shift.shift_role_id,'status',v_shift.status);
  end if;

  if p_action='start' then
    insert into public.atlas_staff_shift_members(guild_id,user_id,staff_since,is_active)
    values(p_guild_id,p_user_id,v_now,true)
    on conflict(guild_id,user_id) do update set is_active=true,updated_at=v_now;
    insert into public.atlas_staff_shift_sessions(guild_id,user_id,started_at,status,shift_role_owned,shift_role_id)
    values(p_guild_id,p_user_id,v_now,'active',p_role_owned,p_role_id) returning * into v_shift;
    v_event := 'shift_started';
  else
    select * into v_shift from public.atlas_staff_shift_sessions
      where guild_id=p_guild_id and user_id=p_user_id and status='active' and ended_at is null
      order by started_at desc limit 1 for update;
    if not found then raise exception 'no active shift' using errcode='P0002'; end if;
    if p_action='afk_start' then
      if coalesce((v_settings.config->>'afk_enabled')::boolean,false) is false then raise exception 'AFK is disabled' using errcode='42501'; end if;
      if exists(select 1 from public.atlas_staff_shift_afk_periods where shift_id=v_shift.id and ended_at is null) then raise exception 'AFK already active' using errcode='23505'; end if;
      if v_settings.config->>'max_afk_count' is not null and
        (select count(*) from public.atlas_staff_shift_afk_periods where shift_id=v_shift.id) >= (v_settings.config->>'max_afk_count')::integer then
        raise exception 'AFK limit reached' using errcode='P0001';
      end if;
      insert into public.atlas_staff_shift_afk_periods(shift_id,guild_id,user_id,started_at)
        values(v_shift.id,p_guild_id,p_user_id,v_now) returning * into v_afk;
      v_event := 'afk_started';
    elsif p_action='afk_end' or p_action='afk_timeout' then
      select * into v_afk from public.atlas_staff_shift_afk_periods where shift_id=v_shift.id and ended_at is null for update;
      if not found then raise exception 'no active AFK' using errcode='P0002'; end if;
      update public.atlas_staff_shift_afk_periods set ended_at=v_now,
        end_reason=case when p_action='afk_timeout' then 'timeout' else 'returned' end where id=v_afk.id returning * into v_afk;
      v_event := case when p_action='afk_timeout' then 'afk_timeout' else 'afk_ended' end;
    elsif p_action in ('end','admin_end','auto_end') then
      if exists(select 1 from public.atlas_staff_shift_afk_periods where shift_id=v_shift.id and ended_at is null) then
        insert into public.atlas_staff_shift_events(guild_id,event_key,event_type,shift_id,actor_user_id,subject_user_id,details,occurred_at)
        values(p_guild_id,'afk-end:'||v_shift.id::text,'afk_ended',v_shift.id,p_actor_id,p_user_id,
          jsonb_build_object('reason','shift_ended','action',p_action),v_now);
      end if;
      update public.atlas_staff_shift_afk_periods set ended_at=v_now,end_reason='shift_ended'
        where shift_id=v_shift.id and ended_at is null;
      update public.atlas_staff_shift_sessions set ended_at=v_now,
        status=case when p_action='auto_end' then 'auto_ended' when p_action='admin_end' then 'admin_ended' else 'completed' end,
        end_reason=case when p_action='auto_end' then 'Automatic Logout' when p_action='admin_end' then 'Admin Logout' else 'logout' end,
        ended_by_discord_id=p_actor_id,updated_at=v_now
        where id=v_shift.id returning * into v_shift;
      v_event := case when p_action='auto_end' then 'shift_auto_ended' when p_action='admin_end' then 'shift_admin_ended' else 'shift_ended' end;
    else
      raise exception 'unsupported action' using errcode='22023';
    end if;
  end if;

  select coalesce(sum(extract(epoch from (coalesce(ended_at,v_now)-started_at))),0)
    into v_afk_seconds from public.atlas_staff_shift_afk_periods where shift_id=v_shift.id;
  v_work_seconds := greatest(0, extract(epoch from (coalesce(v_shift.ended_at,v_now)-v_shift.started_at))
    - case when coalesce((v_settings.config->>'afk_counts_as_work')::boolean,false) then 0 else v_afk_seconds end);

  insert into public.atlas_staff_shift_events(guild_id,event_key,event_type,shift_id,actor_user_id,subject_user_id,details,occurred_at)
  values(p_guild_id,p_event_key,v_event,v_shift.id,p_actor_id,p_user_id,
    jsonb_build_object('action',p_action,'role_owned',v_shift.shift_role_owned),v_now);
  return jsonb_build_object('ok',true,'duplicate',false,'shift_id',v_shift.id,'role_owned',v_shift.shift_role_owned,'role_id',v_shift.shift_role_id,
    'status',v_shift.status,'started_at',v_shift.started_at,'ended_at',v_shift.ended_at,
    'afk_seconds',v_afk_seconds,'work_seconds',v_work_seconds,'event_type',v_event);
end;
$$;

-- A compact per-guild runtime snapshot for bot restart recovery and limit enforcement.
create or replace function public.atlas_staff_shift_runtime(p_guild_id text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_result jsonb;
begin
  if p_guild_id !~ '^[0-9]{17,20}$' then raise exception 'invalid guild id' using errcode='22023'; end if;
  select jsonb_build_object(
    'settings', coalesce((select config from public.atlas_staff_shift_settings where guild_id=p_guild_id),'{}'::jsonb),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object(
      'id',s.id,'user_id',s.user_id,'started_at',s.started_at,'role_owned',s.shift_role_owned,'role_id',s.shift_role_id,
      'active',s.status='active' and s.ended_at is null,
      'completed_afk_seconds',coalesce((select sum(extract(epoch from (coalesce(ap.ended_at,now())-ap.started_at)))
        from public.atlas_staff_shift_afk_periods ap where ap.shift_id=s.id and ap.ended_at is not null),0),
      'afk_started_at',a.started_at) order by s.started_at)
      from public.atlas_staff_shift_sessions s left join public.atlas_staff_shift_afk_periods a
       on a.shift_id=s.id and a.ended_at is null
      where s.guild_id=p_guild_id and ((s.status='active' and s.ended_at is null) or (s.status<>'active' and s.shift_role_owned))
    ),'[]'::jsonb)
  ) into v_result;
  return v_result;
end; $$;

-- Clear ownership only after Discord confirms role removal; safe to retry after restart.
create or replace function public.atlas_staff_shift_role_released(p_guild_id text,p_shift_id uuid)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare n integer;
begin
  update public.atlas_staff_shift_sessions set shift_role_owned=false,updated_at=now()
   where guild_id=p_guild_id and id=p_shift_id and status<>'active' and shift_role_owned=true;
  get diagnostics n=row_count;
  return n=1;
end; $$;

revoke all on function public.atlas_staff_shift_action(text,text,text,text,text,boolean,text) from public,anon,authenticated;
revoke all on function public.atlas_staff_shift_runtime(text) from public,anon,authenticated;
revoke all on function public.atlas_staff_shift_role_released(text,uuid) from public,anon,authenticated;
grant execute on function public.atlas_staff_shift_action(text,text,text,text,text,boolean,text),
  public.atlas_staff_shift_runtime(text), public.atlas_staff_shift_role_released(text,uuid) to service_role;


-- Bounded dashboard read model. Statistics are computed in Postgres from timestamp overlap,
-- subtracting AFK intervals from actual work time. The endpoint limits members and log rows.
create or replace function public.atlas_staff_shift_dashboard(
  p_guild_id text,
  p_timezone text default 'UTC',
  p_search text default '',
  p_limit integer default 50,
  p_offset integer default 0
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_now timestamptz := clock_timestamp();
  v_day timestamptz;
  v_week timestamptz;
  v_month timestamptz;
  v_result jsonb;
begin
  if p_guild_id is null or p_guild_id !~ '^[0-9]{17,20}$'
     or p_limit < 1 or p_limit > 100 or p_offset < 0 or p_offset > 10000
     or char_length(coalesce(p_search,'')) > 80 then
    raise exception 'invalid shift dashboard request' using errcode='22023';
  end if;
  if not exists(select 1 from pg_timezone_names where name=p_timezone) then
    p_timezone := 'UTC';
  end if;
  v_day := date_trunc('day', v_now at time zone p_timezone) at time zone p_timezone;
  v_week := date_trunc('week', v_now at time zone p_timezone) at time zone p_timezone;
  v_month := date_trunc('month', v_now at time zone p_timezone) at time zone p_timezone;

  with scoped_members as (
    select m.user_id, m.staff_since, m.is_active
    from public.atlas_staff_shift_members m
    where m.guild_id=p_guild_id and (coalesce(p_search,'')='' or m.user_id ilike '%'||p_search||'%')
  ),
  shift_rows as (
    select s.id,s.user_id,s.started_at,coalesce(s.ended_at,v_now) as ended_at,s.status,
      greatest(0,extract(epoch from (coalesce(s.ended_at,v_now)-s.started_at))) as gross_seconds,
      greatest(0,extract(epoch from (least(coalesce(s.ended_at,v_now),v_now)-greatest(s.started_at,v_day)))) as day_gross,
      greatest(0,extract(epoch from (least(coalesce(s.ended_at,v_now),v_now)-greatest(s.started_at,v_week)))) as week_gross,
      greatest(0,extract(epoch from (least(coalesce(s.ended_at,v_now),v_now)-greatest(s.started_at,v_month)))) as month_gross
    from public.atlas_staff_shift_sessions s
    join scoped_members m on m.user_id=s.user_id
    where s.guild_id=p_guild_id
  ),
  shift_afk as (
    select sr.id,sr.user_id,
      coalesce(sum(greatest(0,extract(epoch from (least(coalesce(a.ended_at,v_now),sr.ended_at)-greatest(a.started_at,sr.started_at))))),0) as afk_seconds,
      coalesce(sum(greatest(0,extract(epoch from (least(coalesce(a.ended_at,v_now),v_now)-greatest(a.started_at,v_day))))),0) as day_afk,
      coalesce(sum(greatest(0,extract(epoch from (least(coalesce(a.ended_at,v_now),v_now)-greatest(a.started_at,v_week))))),0) as week_afk,
      coalesce(sum(greatest(0,extract(epoch from (least(coalesce(a.ended_at,v_now),v_now)-greatest(a.started_at,v_month))))),0) as month_afk,
      count(a.id) as afk_count
    from shift_rows sr left join public.atlas_staff_shift_afk_periods a on a.shift_id=sr.id
    group by sr.id,sr.user_id
  ),
  member_stats as (
    select m.user_id,m.staff_since,m.is_active,
      count(sr.id) filter(where sr.status<>'active') as completed_shifts,
      coalesce(sum(sr.gross_seconds-coalesce(sa.afk_seconds,0)) filter(where sr.status<>'active'),0) as completed_work,
      coalesce(sum(sr.gross_seconds-coalesce(sa.afk_seconds,0)) filter(where sr.started_at<v_now),0) as total_work,
      coalesce(sum(greatest(0,sr.day_gross-coalesce(sa.day_afk,0))),0) as day_work,
      coalesce(sum(greatest(0,sr.week_gross-coalesce(sa.week_afk,0))),0) as week_work,
      coalesce(sum(greatest(0,sr.month_gross-coalesce(sa.month_afk,0))),0) as month_work,
      coalesce(sum(sa.afk_seconds),0) as total_afk,
      coalesce(sum(sa.afk_count),0) as afk_count,
      max(sr.started_at) as last_started,
      max(sr.ended_at) filter(where sr.status<>'active') as last_ended,
      bool_or(sr.status='active') as has_active,
      bool_or(sr.status='active' and exists(select 1 from public.atlas_staff_shift_afk_periods a2 where a2.shift_id=sr.id and a2.ended_at is null)) as is_afk
    from scoped_members m left join shift_rows sr on sr.user_id=m.user_id
    left join shift_afk sa on sa.id=sr.id
    group by m.user_id,m.staff_since,m.is_active
  ),
  ordered_members as (
    select *, count(*) over() as total_count from member_stats
    order by has_active desc,last_started desc nulls last,user_id
    limit p_limit offset p_offset
  ),
  member_count as (select count(*) as total_count from member_stats),
  logs as (
    select id,event_type,actor_user_id,subject_user_id,shift_id,details,occurred_at
    from public.atlas_staff_shift_events
    where guild_id=p_guild_id and (coalesce(p_search,'')='' or subject_user_id ilike '%'||p_search||'%')
    order by occurred_at desc limit 100
  )
  select jsonb_build_object(
    'generated_at',v_now,
    'periods',jsonb_build_object('day_starts_at',v_day,'week_starts_at',v_week,'month_starts_at',v_month,'timezone',p_timezone),
    'total_members',coalesce((select total_count from member_count),0),
    'team_totals',(select jsonb_build_object(
      'active_members',count(*) filter(where has_active),
      'day_work_seconds',round(coalesce(sum(day_work),0))::bigint,
      'week_work_seconds',round(coalesce(sum(week_work),0))::bigint,
      'month_work_seconds',round(coalesce(sum(month_work),0))::bigint
    ) from member_stats),
    'members',coalesce((select jsonb_agg(jsonb_build_object(
      'user_id',user_id,'staff_since',staff_since,'is_active',is_active,
      'status',case when is_afk then 'afk' when has_active then 'on_shift' else 'offline' end,
      'completed_shifts',completed_shifts,'day_work_seconds',round(day_work)::bigint,
      'week_work_seconds',round(week_work)::bigint,'month_work_seconds',round(month_work)::bigint,
      'total_work_seconds',round(total_work)::bigint,'total_afk_seconds',round(total_afk)::bigint,'afk_count',afk_count,
      'average_shift_seconds',case when completed_shifts>0 then round(completed_work/completed_shifts)::bigint else 0 end,
      'last_started_at',last_started,'last_ended_at',last_ended
    )) from ordered_members),'[]'::jsonb),
    'logs',coalesce((select jsonb_agg(to_jsonb(logs)) from logs),'[]'::jsonb)
  ) into v_result;
  return v_result;
end; $$;

revoke all on function public.atlas_staff_shift_dashboard(text,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.atlas_staff_shift_dashboard(text,text,text,integer,integer) to service_role;
