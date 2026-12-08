-- Apply after 20261206_api_usage_limit.sql. Both tables remain server-only.
begin;
alter table public.api_usage enable row level security;
alter table public.security_events enable row level security;
revoke all on public.api_usage, public.security_events from anon, authenticated;
grant all on public.api_usage, public.security_events to service_role;
-- NULL means the provider did not report usage; never estimate tokens.
alter table public.api_usage alter column input_tokens drop not null;
alter table public.api_usage alter column output_tokens drop not null;
create index if not exists security_events_user_kind_created_idx on public.security_events(user_id, kind, created_at desc);

create or replace function public.warsaw_day_bounds(p_at timestamptz)
returns table(starts_at timestamptz, resets_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select (p_at at time zone 'Europe/Warsaw')::date::timestamp at time zone 'Europe/Warsaw',
    ((p_at at time zone 'Europe/Warsaw')::date + 1)::timestamp at time zone 'Europe/Warsaw';
$$;
revoke all on function public.warsaw_day_bounds(timestamptz) from public, anon, authenticated;
grant execute on function public.warsaw_day_bounds(timestamptz) to service_role;

create or replace function public.record_security_event(p_user_id uuid, p_user_email text, p_kind text, p_reason text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if p_kind not in ('odrzucone wejście', 'odrzucony dokument', 'zatrzymana odpowiedź', 'limit godzinowy', 'limit dzienny', 'brak dostępu')
    or p_kind is null or p_reason is null or length(p_reason) > 250 then
    raise exception 'Invalid security event';
  end if;
  if p_kind in ('limit godzinowy', 'limit dzienny') then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(coalesce(p_user_id::text, 'anonymous') || p_kind, 1));
    if exists (select 1 from public.security_events where user_id is not distinct from p_user_id
      and kind = p_kind and created_at > pg_catalog.clock_timestamp() - interval '10 minutes') then return; end if;
  end if;
  insert into public.security_events(user_id, user_email, kind, reason)
    values(p_user_id, p_user_email, p_kind, p_reason);
end;
$$;
revoke all on function public.record_security_event(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.record_security_event(uuid, text, text, text) to service_role;

drop function if exists public.reserve_api_usage(uuid, text, text, text, integer);
create or replace function public.reserve_api_usage(
  p_user_id uuid, p_user_email text, p_endpoint text, p_model text, p_limit integer,
  p_daily_limit integer default 10000, p_existing_id bigint default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_now timestamptz; v_start timestamptz; v_reset timestamptz; v_release timestamptz;
  v_count bigint; v_tokens bigint; v_id bigint; v_kind text;
begin
  if p_user_id is null or p_limit is null or p_limit < 1 or p_daily_limit is null or p_daily_limit < 1 then
    raise exception 'Invalid usage reservation';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 0));
  v_now := pg_catalog.clock_timestamp();
  select starts_at, resets_at into v_start, v_reset from public.warsaw_day_bounds(v_now);
  if p_existing_id is not null and not exists(select 1 from public.api_usage where id = p_existing_id and user_id = p_user_id) then
    raise exception 'Invalid usage reservation';
  end if;
  select coalesce(sum(coalesce(input_tokens, 0)::bigint + coalesce(output_tokens, 0)::bigint), 0) into v_tokens
    from public.api_usage where user_id = p_user_id and created_at >= v_start and created_at < v_reset;
  if v_tokens >= p_daily_limit then
    v_kind := 'limit dzienny'; v_release := v_reset;
  elsif p_existing_id is null then
    select count(*) into v_count from public.api_usage where user_id = p_user_id and created_at > v_now - interval '60 minutes';
    if v_count >= p_limit then
      v_kind := 'limit godzinowy';
      select created_at + interval '60 minutes' into v_release from public.api_usage
        where user_id = p_user_id and created_at > v_now - interval '60 minutes'
        order by created_at offset (v_count - p_limit) limit 1;
    end if;
  end if;
  if v_kind is not null then
    perform public.record_security_event(p_user_id, p_user_email, v_kind,
      case when v_kind = 'limit dzienny' then 'Wyczerpano dzienny limit tokenów.' else 'Wyczerpano godzinowy limit wywołań.' end);
    return jsonb_build_object('allowed', false, 'kind', v_kind, 'resets_at', v_release,
      'retry_after_seconds', greatest(1, ceil(extract(epoch from (v_release - v_now)))::integer));
  end if;
  if p_existing_id is null then
    insert into public.api_usage(created_at, user_id, user_email, endpoint, model, input_tokens, output_tokens)
      values(v_now, p_user_id, p_user_email, p_endpoint, p_model, 0, 0) returning id into v_id;
  else
    v_id := p_existing_id;
    update public.api_usage set endpoint = p_endpoint, model = p_model where id = v_id and user_id = p_user_id;
  end if;
  return jsonb_build_object('allowed', true, 'usage_id', v_id::text, 'retry_after_seconds', 0);
end;
$$;
revoke all on function public.reserve_api_usage(uuid, text, text, text, integer, integer, bigint) from public, anon, authenticated;
grant execute on function public.reserve_api_usage(uuid, text, text, text, integer, integer, bigint) to service_role;

-- Aggregate inside Postgres, without the REST row limit truncating today's totals.
create or replace function public.security_dashboard()
returns jsonb language sql stable security invoker set search_path = '' as $$
  with bounds as (select * from public.warsaw_day_bounds(now())),
  logs as (select id::text, created_at, user_id, user_email, kind, reason from public.security_events order by created_at desc, id desc limit 50),
  alerts as (
    select user_id, (array_agg(user_email order by created_at desc))[1] user_email, kind, max(created_at) last_at
    from public.security_events, bounds where created_at >= starts_at and created_at < resets_at
      and kind in ('limit godzinowy', 'limit dzienny') group by user_id, kind
  ),
  ranking as (
    select user_id, (array_agg(user_email order by created_at desc))[1] user_email,
      sum(coalesce(input_tokens, 0)::bigint) input_tokens, sum(coalesce(output_tokens, 0)::bigint) output_tokens,
      sum(coalesce(input_tokens, 0)::bigint + coalesce(output_tokens, 0)::bigint) total_tokens,
      count(*) filter (where input_tokens is null or output_tokens is null) unknown_usage
    from public.api_usage, bounds where created_at >= starts_at and created_at < resets_at group by user_id
  )
  select jsonb_build_object('starts_at', starts_at, 'resets_at', resets_at,
    'logs', coalesce((select jsonb_agg(logs order by created_at desc, id::bigint desc) from logs), '[]'::jsonb),
    'alerts', coalesce((select jsonb_agg(alerts order by last_at desc) from alerts), '[]'::jsonb),
    'ranking', coalesce((select jsonb_agg(r order by total_tokens desc, user_id) from
      (select * from ranking order by total_tokens desc, user_id limit 20) r), '[]'::jsonb)) from bounds;
$$;
revoke all on function public.security_dashboard() from public, anon, authenticated;
grant execute on function public.security_dashboard() to service_role;
commit;
