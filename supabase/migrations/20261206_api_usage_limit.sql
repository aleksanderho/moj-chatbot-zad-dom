-- api_usage już istnieje i ma RLS bez polityk. Nie otwieramy dostępu użytkownikom.
begin;
create index if not exists api_usage_user_id_created_at_idx on public.api_usage (user_id, created_at desc);

create or replace function public.reserve_api_usage(
  p_user_id uuid, p_user_email text, p_endpoint text, p_model text, p_limit integer
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  v_now timestamptz;
  v_count bigint;
  v_release timestamptz;
begin
  if p_user_id is null or p_limit is null or p_limit < 1 then
    raise exception 'Invalid usage reservation';
  end if;
  -- Ten sam użytkownik i wszystkie endpointy dzielą blokadę transakcyjną.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 0));
  v_now := pg_catalog.clock_timestamp();
  select count(*) into v_count from public.api_usage
    where user_id = p_user_id and created_at > v_now - interval '60 minutes';
  if v_count >= p_limit then
    -- Działa również po obniżeniu progu, gdy musi wygasnąć więcej niż jeden wpis.
    select created_at + interval '60 minutes' into v_release from public.api_usage
      where user_id = p_user_id and created_at > v_now - interval '60 minutes'
      order by created_at offset (v_count - p_limit) limit 1;
    return jsonb_build_object('allowed', false, 'retry_after_seconds',
      greatest(1, ceil(extract(epoch from (v_release - v_now)))::integer));
  end if;
  insert into public.api_usage (created_at, user_id, user_email, endpoint, model, input_tokens, output_tokens)
    values (v_now, p_user_id, p_user_email, p_endpoint, p_model, 0, 0);
  return jsonb_build_object('allowed', true, 'retry_after_seconds', 0);
end;
$$;
revoke all on function public.reserve_api_usage(uuid, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.reserve_api_usage(uuid, text, text, text, integer) to service_role;
commit;
