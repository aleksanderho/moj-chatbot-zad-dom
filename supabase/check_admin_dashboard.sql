-- Uruchom w Supabase SQL Editor. Zapytanie tylko odczytuje dane i zwraca dwa wiersze.
-- Stawki kontrolne w USD za milion tokenów z lib/model-prices.ts na 13.12.2026.
with prices(model, input_rate, output_rate) as (
  values
    ('google/gemini-3.8-flash', 0.75, 3.75),
    ('google/gemini-3.8-flash-20260902', 0.75, 3.75),
    ('google/gemini-3.1-flash-image-preview', 0.50, 60),
    ('openai/text-embedding-3-small', 0.02, 0)
), periods as (
  select dni, (now() at time zone 'Europe/Warsaw')::date as do_dnia
  from (values (7), (30)) as ranges(dni)
), bounds as (
  select dni, do_dnia - (dni - 1) as od_dnia, do_dnia,
    (do_dnia - (dni - 1))::timestamp at time zone 'Europe/Warsaw' as start_at,
    (do_dnia + 1)::timestamp at time zone 'Europe/Warsaw' as end_at
  from periods
)
select dni, od_dnia, do_dnia,
  (select count(*) from auth.users
   where deleted_at is null and created_at >= start_at and created_at < end_at) as nowe_konta,
  (select count(*) from public.conversations
   where created_at >= start_at and created_at < end_at) as rozmowy,
  wejscie + wyjscie as tokeny, wejscie, wyjscie, niepelne, bez_wyceny,
  -- NULL odpowiada „brak danych” na kafelku kosztu.
  case when bez_wyceny = 0 and wejscie + wyjscie > 0 then amount / 1000000 end as koszt_usd
from bounds
cross join lateral (
  select coalesce(sum(input_tokens), 0) as wejscie,
    coalesce(sum(output_tokens), 0) as wyjscie,
    count(*) filter (where input_tokens is null or output_tokens is null) as niepelne,
    -- Jeden wiersz liczymy najwyżej raz. Rezerwacja z dwoma zerami nic nie kosztuje.
    count(*) filter (where input_tokens is null or output_tokens is null
      or (p.model is null and (input_tokens <> 0 or output_tokens <> 0))) as bez_wyceny,
    sum(input_tokens * input_rate + output_tokens * output_rate) as amount
  from public.api_usage u left join prices p on p.model = u.model
  where u.created_at >= start_at and u.created_at < end_at
) as totals
order by dni;
