-- Panel administratora i-sofa. Uruchom po 20261208_tokens_security_panel.sql.
begin;

-- user_id i user_email wskazują wykonawcę. Zachowaj też cel zmiany w chwili operacji.
alter table public.security_events
  add column if not exists target_user_id uuid,
  add column if not exists target_email text;

-- Obie funkcje zwracają tylko statystyki. Nie udzielają dostępu do tabel Auth ani rozmów.
-- Strefa funkcji wyznacza granice dni kalendarzowych także w dni zmiany czasu.
create or replace function public.admin_dashboard()
returns jsonb language plpgsql stable security definer
set search_path = '' set timezone = 'Europe/Warsaw' as $$
begin
  return (
    with days as (
      select current_date - n as day from generate_series(0, 6) as n
    ), accounts as (
      select created_at::date as day, count(*) as users
      from auth.users
      where deleted_at is null and created_at >= current_date - 6 and created_at < current_date + 1
      group by 1
    ), chats as (
      select created_at::date as day, count(*) as conversations
      from public.conversations
      where created_at >= current_date - 6 and created_at < current_date + 1
      group by 1
    ), models as (
      select created_at::date as day, model,
        sum(coalesce(input_tokens, 0)::bigint) as input_tokens,
        sum(coalesce(output_tokens, 0)::bigint) as output_tokens,
        count(*) filter (where input_tokens is null or output_tokens is null) as unknown_usage
      from public.api_usage
      where created_at >= current_date - 6 and created_at < current_date + 1
      group by 1, model
    ), daily_usage as (
      select day, jsonb_agg(to_jsonb(models) - 'day' order by model) as usage
      from models group by day
    )
    select jsonb_agg(jsonb_build_object(
      'date', to_char(day, 'YYYY-MM-DD'),
      'users', coalesce(users, 0),
      'conversations', coalesce(conversations, 0),
      'usage', coalesce(usage, '[]'::jsonb)
    ) order by day)
    from days left join accounts using (day) left join chats using (day) left join daily_usage using (day)
  );
end;
$$;

create or replace function public.admin_user_stats()
returns jsonb language plpgsql stable security definer
set search_path = '' set timezone = 'Europe/Warsaw' as $$
begin
  return (
    with chats as (
      select user_id, count(*) as conversations
      from public.conversations group by user_id
    ), refusals as (
      -- Cała historia faktycznie zapisanych odmów, bez działań administratora na kontach.
      select user_id, count(*) as blocked_attempts
      from public.security_events
      where kind in ('odrzucone wejście', 'odrzucony dokument', 'zatrzymana odpowiedź',
                     'limit godzinowy', 'limit dzienny', 'brak dostępu')
      group by user_id
    ), calls as (
      select user_id, created_at >= current_date as today,
        coalesce(input_tokens, 0)::bigint + coalesce(output_tokens, 0)::bigint as tokens,
        input_tokens is null or output_tokens is null as incomplete
      from public.api_usage
      where created_at >= current_date - 6 and created_at < current_date + 1
    ), totals as (
      select user_id, sum(tokens) as tokens_week, sum(tokens) filter (where today) as tokens_today,
        count(*) filter (where incomplete) as unknown_week,
        count(*) filter (where incomplete and today) as unknown_today
      from calls group by user_id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', u.id,
      'conversations', coalesce(chats.conversations, 0),
      'tokens_week', coalesce(totals.tokens_week, 0),
      'tokens_today', coalesce(totals.tokens_today, 0),
      'unknown_week', coalesce(totals.unknown_week, 0),
      'unknown_today', coalesce(totals.unknown_today, 0),
      'blocked_attempts', coalesce(refusals.blocked_attempts, 0)
    )), '[]'::jsonb)
    from auth.users u
    left join chats on chats.user_id = u.id
    left join refusals on refusals.user_id = u.id
    left join totals on totals.user_id = u.id
    where u.deleted_at is null
  );
end;
$$;

revoke all on function public.admin_dashboard(), public.admin_user_stats() from public, anon, authenticated;
grant execute on function public.admin_dashboard(), public.admin_user_stats() to service_role;

-- Jak w 20261208_tokens_security_panel.sql, ze wskazaniem konta docelowego w logs.
create or replace function public.security_dashboard(p_daily_limit integer default 10000)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_daily_limit is null or p_daily_limit < 1 then
    raise exception 'Invalid daily limit';
  end if;
  return (
    with bounds as (select * from public.warsaw_day_bounds(now())),
    logs as (
      select id::text, created_at, user_id, user_email, target_user_id, target_email, kind, reason
      from public.security_events order by created_at desc, id desc limit 50
    ),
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
notify pgrst, 'reload schema';
commit;
