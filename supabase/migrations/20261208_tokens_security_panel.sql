-- Apply after 20261208_tokens_security.sql. No public access to dashboard data.
begin;
drop function if exists public.security_dashboard();
create or replace function public.security_dashboard(p_daily_limit integer default 10000)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_daily_limit is null or p_daily_limit < 1 then
    raise exception 'Invalid daily limit';
  end if;
  return (
    with bounds as (select * from public.warsaw_day_bounds(now())),
    logs as (select id::text, created_at, user_id, user_email, kind, reason from public.security_events order by created_at desc, id desc limit 50),
    alerts as (
      select user_id, (array_agg(user_email order by created_at desc))[1] user_email, kind, max(created_at) last_at
      from public.security_events, bounds where created_at >= starts_at and created_at < resets_at
        and kind in ('limit godzinowy', 'limit dzienny') group by user_id, kind
    ),
    usage as (
      select user_id, (array_agg(user_email order by created_at desc, id desc))[1] user_email,
        sum(coalesce(input_tokens, 0)::bigint) input_tokens, sum(coalesce(output_tokens, 0)::bigint) output_tokens,
        sum(coalesce(input_tokens, 0)::bigint + coalesce(output_tokens, 0)::bigint) total_tokens,
        count(*) filter (where input_tokens is null or output_tokens is null) unknown_usage
      from public.api_usage, bounds where created_at >= starts_at and created_at < resets_at group by user_id
    )
    select jsonb_build_object('starts_at', starts_at, 'resets_at', resets_at, 'generated_at', now(),
      'daily_token_limit', p_daily_limit,
      'logs', coalesce((select jsonb_agg(logs order by created_at desc, id::bigint desc) from logs), '[]'::jsonb),
      'alerts', coalesce((select jsonb_agg(alerts order by last_at desc) from alerts), '[]'::jsonb),
      -- Evaluate every user before applying the ranking's top-20 limit.
      'token_alerts', coalesce((select jsonb_agg(u order by total_tokens desc, user_id)
        from usage u where total_tokens >= ceil(p_daily_limit * 0.8)), '[]'::jsonb),
      'ranking', coalesce((select jsonb_agg(r order by total_tokens desc, user_id) from
        (select * from usage order by total_tokens desc, user_id limit 20) r), '[]'::jsonb)) from bounds
  );
end;
$$;
revoke all on function public.security_dashboard(integer) from public, anon, authenticated;
grant execute on function public.security_dashboard(integer) to service_role;
commit;
