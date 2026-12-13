-- Po 20261213_admin_panel.sql. Aktualizuje tylko statystyki panelu.
begin;

-- Jedna sygnatura dla PostgREST. Starszy panel nadal może wywołać funkcję bez parametrów.
drop function if exists public.admin_dashboard();
create or replace function public.admin_dashboard(p_days integer default 7)
returns jsonb language plpgsql stable security definer
set search_path = '' set timezone = 'Europe/Warsaw' as $$
declare
  first_day date;
begin
  if p_days is null or p_days not in (7, 30) then
    raise exception 'Invalid dashboard period' using errcode = '22023';
  end if;
  first_day := current_date - (p_days - 1);
  return (
    with days as (
      select first_day + n as day from generate_series(0, p_days - 1) as n
    ), accounts as (
      select created_at::date as day, count(*) as users
      from auth.users
      where deleted_at is null and created_at >= first_day and created_at < current_date + 1
      group by 1
    ), chats as (
      select created_at::date as day, count(*) as conversations
      from public.conversations
      where created_at >= first_day and created_at < current_date + 1
      group by 1
    ), models as (
      select created_at::date as day, model,
        sum(coalesce(input_tokens, 0)::bigint) as input_tokens,
        sum(coalesce(output_tokens, 0)::bigint) as output_tokens,
        count(*) filter (where input_tokens is null or output_tokens is null) as unknown_usage,
        -- Rozłączne z niepełnymi wywołaniami. Rezerwacja z dwoma zerami nie wymaga wyceny.
        count(*) filter (where input_tokens is not null and output_tokens is not null
                         and (input_tokens > 0 or output_tokens > 0)) as metered_calls
      from public.api_usage
      where created_at >= first_day and created_at < current_date + 1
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

revoke all on function public.admin_dashboard(integer) from public, anon, authenticated;
grant execute on function public.admin_dashboard(integer) to service_role;
notify pgrst, 'reload schema';
commit;
