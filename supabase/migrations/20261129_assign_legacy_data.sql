-- Wykonaj w Supabase SQL Editor jako postgres.
-- Najpierw uruchom 20261129_knowledge_user_rls.sql, który dodaje user_id do documents/chunks.
-- Przypisuje wyłącznie dane bez właściciela do istniejącego konta 69ogang69@gmail.com.
-- Nie zmienia schematu ani RLS. Całość wycofuje się przy błędzie lub konflikcie profili.
begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

do $$
declare
  target_user uuid;
  target_count integer;
  source_table text;
  old_profile public.user_profiles%rowtype;
  current_profile public.user_profiles%rowtype;
  has_current_profile boolean;
  assigned_conversations bigint;
  assigned_messages bigint;
  assigned_documents bigint;
  assigned_chunks bigint;
  assigned_profiles bigint := 0;
  merged_profiles bigint := 0;
begin
  -- Tożsamość docelową ustala baza Auth, nie identyfikator przekazany z aplikacji.
  select count(*) into target_count from auth.users where lower(email) = '69ogang69@gmail.com';
  if target_count <> 1 then
    raise exception 'Oczekiwano dokładnie jednego konta 69ogang69@gmail.com. Najpierw sprawdź Authentication > Users.';
  end if;
  select id into strict target_user from auth.users where lower(email) = '69ogang69@gmail.com';

  foreach source_table in array array['conversations', 'messages', 'user_profiles', 'documents', 'chunks'] loop
    if not exists (select 1 from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = source_table and c.column_name = 'user_id' and c.udt_name = 'uuid')
    then raise exception 'Tabela % wymaga user_id uuid. Dla documents/chunks najpierw wykonaj 20261129_knowledge_user_rls.sql.', source_table;
    end if;
  end loop;

  lock table public.conversations, public.messages, public.user_profiles, public.documents, public.chunks
    in share row exclusive mode;
  -- Nie rozrywamy relacji rodzic-dziecko ani nie przejmujemy danych innych kont.
  if exists (
    select 1 from public.messages m left join public.conversations c on c.id = m.conversation_id
    where (m.user_id is null and (c.id is null or (c.user_id is not null and c.user_id <> target_user)))
      or (c.user_id is null and m.user_id is not null and m.user_id <> target_user)
  ) then raise exception 'Niezgodni właściciele rozmowy i wiadomości. Nie przypisano żadnych danych.'; end if;
  if exists (
    select 1 from public.chunks c left join public.documents d on d.id = c.document_id
    where (c.user_id is null and (d.id is null or (d.user_id is not null and d.user_id <> target_user)))
      or (d.user_id is null and c.user_id is not null and c.user_id <> target_user)
  ) then raise exception 'Niezgodni właściciele dokumentu i fragmentów. Nie przypisano żadnych danych.'; end if;

  update public.conversations set user_id = target_user where user_id is null;
  get diagnostics assigned_conversations = row_count;
  update public.messages m set user_id = target_user where m.user_id is null
    and exists (select 1 from public.conversations c where c.id = m.conversation_id and c.user_id = target_user);
  get diagnostics assigned_messages = row_count;
  update public.documents set user_id = target_user where user_id is null;
  get diagnostics assigned_documents = row_count;
  update public.chunks c set user_id = target_user where c.user_id is null
    and exists (select 1 from public.documents d where d.id = c.document_id and d.user_id = target_user);
  get diagnostics assigned_chunks = row_count;

  -- Jeden profil na konto. Scalamy tylko zgodne dane; konflikt wycofuje całą transakcję.
  for old_profile in select * from public.user_profiles where user_id is null order by id loop
    select * into current_profile from public.user_profiles where user_id = target_user;
    has_current_profile := found;
    if jsonb_typeof(coalesce(old_profile.preferences, '{}'::jsonb)) <> 'object' then
      raise exception 'Stary profil ma nieprawidłowy format preferencji. Nie przypisano danych.';
    end if;
    if not has_current_profile then
      update public.user_profiles set user_id = target_user where id = old_profile.id and user_id is null;
      assigned_profiles := assigned_profiles + 1;
    else
      if jsonb_typeof(coalesce(current_profile.preferences, '{}'::jsonb)) <> 'object'
        or (nullif(btrim(current_profile.name), '') is not null and nullif(btrim(old_profile.name), '') is not null
          and btrim(current_profile.name) <> btrim(old_profile.name))
        or exists (
          select 1 from jsonb_each(coalesce(old_profile.preferences, '{}'::jsonb)) old_fact
            join jsonb_each(coalesce(current_profile.preferences, '{}'::jsonb)) current_fact using (key)
          where old_fact.value is distinct from current_fact.value
        )
      then raise exception 'Konflikt starego i obecnego profilu. Całość wycofano, aby nie nadpisać imienia lub preferencji.';
      end if;
      -- Scalanie usuwa tylko nadmiarowy wiersz po zachowaniu jego imienia i wszystkich preferencji.
      -- Nie dopuszczamy nieznanych zależności, które DELETE mógłby usunąć kaskadowo.
      if exists (select 1 from pg_constraint where contype = 'f' and confrelid = 'public.user_profiles'::regclass) then
        raise exception 'Inne rekordy wskazują na stary profil. Potrzebne jest osobne scalenie tych relacji.';
      end if;
      update public.user_profiles
        set name = case when nullif(btrim(current_profile.name), '') is null then old_profile.name else current_profile.name end,
          preferences = coalesce(old_profile.preferences, '{}'::jsonb) || coalesce(current_profile.preferences, '{}'::jsonb)
        where id = current_profile.id and user_id = target_user;
      delete from public.user_profiles where id = old_profile.id and user_id is null;
      merged_profiles := merged_profiles + 1;
    end if;
  end loop;

  perform set_config('app.legacy_assignment_result', jsonb_build_object(
    'user_id', target_user, 'email', '69ogang69@gmail.com',
    'conversations', assigned_conversations, 'messages', assigned_messages,
    'documents', assigned_documents, 'chunks', assigned_chunks,
    'profiles_assigned', assigned_profiles, 'profiles_merged', merged_profiles
  )::text, true);
end;
$$;

-- Wynik pokazuje UUID konta i liczbę przypisanych/scalonych rekordów, bez treści danych.
select * from jsonb_to_record(current_setting('app.legacy_assignment_result')::jsonb) as result(
  user_id uuid, email text, conversations bigint, messages bigint, documents bigint, chunks bigint,
  profiles_assigned bigint, profiles_merged bigint
);
commit;
