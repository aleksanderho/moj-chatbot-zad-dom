-- Wklej CAŁY plik do Supabase > SQL Editor i uruchom jako postgres.
-- Stare wiersze pozostają w bazie z user_id = NULL (niewidoczne dla kont).
-- Po wykonaniu potrzebne jest przełączenie aplikacji na klienta użytkownika.
begin;

-- Dodajemy domyślną wartość osobno, aby nie przypisać starych danych przypadkowej osobie.
alter table public.documents add column if not exists user_id uuid references auth.users(id) on delete cascade;
alter table public.chunks add column if not exists user_id uuid references auth.users(id) on delete cascade;
alter table public.documents alter column user_id set default auth.uid();
alter table public.chunks alter column user_id set default auth.uid();
alter table public.documents enable row level security;
alter table public.chunks enable row level security;
create index if not exists documents_user_id_idx on public.documents(user_id);
create index if not exists chunks_user_document_idx on public.chunks(user_id, document_id);

-- Polityki permissive łączą się przez OR: usuwamy stare zasady tylko tych dwóch tabel.
do $$
declare p record;
begin
  for p in select tablename, policyname from pg_policies
    where schemaname = 'public' and tablename in ('documents', 'chunks')
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

create policy documents_own_rows on public.documents for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy chunks_own_rows on public.chunks for all to authenticated
  using (user_id = (select auth.uid()) and exists (
    select 1 from public.documents d where d.id = chunks.document_id and d.user_id = (select auth.uid())
  ))
  with check (user_id = (select auth.uid()) and exists (
    select 1 from public.documents d where d.id = chunks.document_id and d.user_id = (select auth.uid())
  ));

-- Klucz secret nie może dalej obsługiwać dawnej, wspólnej bazy wiedzy.
revoke all on public.documents, public.chunks from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.documents, public.chunks to authenticated;
do $$
declare sequence_name text; table_name text;
begin
  foreach table_name in array array['public.documents', 'public.chunks'] loop
    sequence_name := pg_get_serial_sequence(table_name, 'id');
    if sequence_name is not null then
      execute format('revoke all on sequence %s from public, anon, authenticated, service_role', sequence_name::regclass);
      execute format('grant usage, select on sequence %s to authenticated', sequence_name::regclass);
    end if;
  end loop;
end $$;

-- Typ vector może być w schemacie public lub extensions. Ustalamy rzeczywisty schemat.
-- Funkcje mają pusty search_path i jawne nazwy schematów; nie omijają RLS.
do $migration$
declare vector_schema text; old_function regprocedure;
begin
  select n.nspname into strict vector_schema
    from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'vector';
  execute format('grant usage on schema %I to authenticated', vector_schema);

  -- Usuwamy również dawne przeciążenia match_chunks (bez CASCADE).
  for old_function in select p.oid::regprocedure from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'match_chunks'
  loop execute format('drop function %s', old_function); end loop;

  execute format($definition$
    create function public.match_chunks(query_embedding %1$I.vector(1536), match_count integer default 3)
    returns table(title text, content text, similarity double precision)
    language sql stable security invoker set search_path = '' as $body$
      select d.title::text, c.content::text,
        1 - (c.embedding operator(%1$I.<=>) query_embedding) as similarity
      from public.chunks c join public.documents d on d.id = c.document_id
      where c.user_id = (select auth.uid()) and d.user_id = (select auth.uid())
        and c.embedding is not null
      order by c.embedding operator(%1$I.<=>) query_embedding
      limit least(greatest(coalesce(match_count, 3), 0), 100)
    $body$;
  $definition$, vector_schema);

  execute format($definition$
    create or replace function public.save_knowledge_document(
      p_title text, p_chunks jsonb, p_pending jsonb, p_expected jsonb
    ) returns jsonb language plpgsql security invoker set search_path = '' as $body$
    declare
      actor uuid := auth.uid(); actual jsonb; new_document_id bigint; item jsonb;
    begin
      if actor is null then raise exception 'authentication_required' using errcode = '42501'; end if;
      if p_title is null or length(btrim(p_title)) = 0 or length(p_title) > 200
        or jsonb_typeof(p_chunks) is distinct from 'array' or jsonb_array_length(p_chunks) = 0
        or jsonb_typeof(p_pending) is distinct from 'array'
        or jsonb_typeof(p_expected) is distinct from 'array'
      then raise exception 'knowledge_invalid_document'; end if;
      lock table public.documents in share row exclusive mode;
      lock table public.chunks in share row exclusive mode;
      select coalesce(jsonb_agg(jsonb_build_object('id', id, 'created_at', created_at) order by id), '[]'::jsonb)
        into actual from public.documents where title = p_title and user_id = actor;
      if jsonb_array_length(actual) <> jsonb_array_length(p_expected) or exists (
        select 1 from jsonb_array_elements(actual) a where not exists (
          select 1 from jsonb_array_elements(p_expected) e
          where (e->>'id')::bigint = (a->>'id')::bigint
            and (e->>'created_at')::timestamptz = (a->>'created_at')::timestamptz
        )
      ) then raise exception 'knowledge_version_conflict'; end if;
      for item in select value from jsonb_array_elements(p_pending) loop
        if jsonb_typeof(item->'embedding') is distinct from 'array'
          or jsonb_array_length(item->'embedding') <> 1536 then raise exception 'knowledge_invalid_embedding'; end if;
        update public.chunks set embedding = (item->'embedding')::text::%1$I.vector(1536)
          where user_id = actor and id = (item->>'id')::bigint
            and content = item->>'content' and embedding is null;
      end loop;
      delete from public.chunks where user_id = actor and document_id in (
        select id from public.documents where title = p_title and user_id = actor
      );
      delete from public.documents where title = p_title and user_id = actor;
      if exists (select 1 from public.chunks where user_id = actor and embedding is null) then
        raise exception 'knowledge_pending_changed';
      end if;
      -- Właściciela obu tabel ustala DEFAULT auth.uid(), nigdy argument funkcji.
      insert into public.documents(title) values (p_title) returning id into new_document_id;
      for item in select value from jsonb_array_elements(p_chunks) loop
        if jsonb_typeof(item->'embedding') is distinct from 'array'
          or jsonb_array_length(item->'embedding') <> 1536
          or item->>'content' is null or length(btrim(item->>'content')) = 0
        then raise exception 'knowledge_invalid_embedding'; end if;
        insert into public.chunks(document_id, chunk_index, content, embedding)
          values (new_document_id, (item->>'chunk_index')::integer, item->>'content',
            (item->'embedding')::text::%1$I.vector(1536));
      end loop;
      return jsonb_build_object('documentId', new_document_id, 'title', p_title, 'chunks', jsonb_array_length(p_chunks));
    end $body$;
  $definition$, vector_schema);

  execute format('revoke all on function public.match_chunks(%I.vector, integer) from public, anon, authenticated, service_role', vector_schema);
  execute format('grant execute on function public.match_chunks(%I.vector, integer) to authenticated', vector_schema);
end $migration$;

create or replace function public.delete_knowledge_document(p_id bigint, p_created_at timestamptz)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if actor is null then raise exception 'authentication_required' using errcode = '42501'; end if;
  lock table public.documents in share row exclusive mode;
  lock table public.chunks in share row exclusive mode;
  if not exists (select 1 from public.documents where id = p_id and created_at = p_created_at and user_id = actor) then
    raise exception 'knowledge_version_conflict';
  end if;
  delete from public.chunks where document_id = p_id and user_id = actor;
  delete from public.documents where id = p_id and user_id = actor;
  return true;
end;
$$;
revoke all on function public.save_knowledge_document(text, jsonb, jsonb, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.delete_knowledge_document(bigint, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.save_knowledge_document(text, jsonb, jsonb, jsonb) to authenticated;
grant execute on function public.delete_knowledge_document(bigint, timestamptz) to authenticated;
notify pgrst, 'reload schema';
commit;
