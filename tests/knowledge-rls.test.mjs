import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";

const migration = await readFile(new URL("../supabase/migrations/20261129_knowledge_user_rls.sql", import.meta.url), "utf8");
const accountA = "11111111-1111-4111-8111-111111111111";
const accountB = "22222222-2222-4222-8222-222222222222";
const embedding = Array.from({ length: 1536 }, (_, i) => i === 0 ? 1 : 0);

// Real PostgreSQL RLS and pgvector in an isolated, in-memory database.
// This checks the migration, not the schema or credentials of the user's live Supabase project.
for (const vectorSchema of ["public", "extensions"]) test(`SQL RLS: dwa konta, pgvector w ${vectorSchema}`, async () => {
  const db = new PGlite({ extensions: { vector } });
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema extensions;
      create extension vector with schema ${vectorSchema};
      create table auth.users (id uuid primary key);
      insert into auth.users values ('${accountA}'), ('${accountB}');
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema auth, public to anon, authenticated, service_role;
      create table public.documents (id bigserial primary key, title text not null, created_at timestamptz default now());
      create table public.chunks (
        id bigserial primary key, document_id bigint references public.documents(id),
        chunk_index integer, content text, embedding ${vectorSchema}.vector(1536)
      );
      insert into public.documents(title) values ('Stary wspólny dokument');
      insert into public.chunks(document_id, chunk_index, content) values (1, 0, 'Stara wspólna treść');
      grant all on public.documents, public.chunks to anon, authenticated, service_role;
      create policy old_public_access on public.documents for all using (true) with check (true);
      create policy old_public_access on public.chunks for all using (true) with check (true);
      create function public.match_chunks(query_embedding ${vectorSchema}.vector, match_count int)
        returns table(secret text) language sql security definer as $$select 'stare dane'::text$$;
      create function public.match_chunks(query_embedding ${vectorSchema}.vector)
        returns text language sql security definer as $$select 'stare dane'::text$$;
    `);
    await db.exec(migration);
    await db.exec(migration); // Safe to rerun; no broad policies or old RPC overloads survive.
    assert.equal((await db.query("select count(*)::int n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and proname='match_chunks'")).rows[0].n, 1);
    assert.equal((await db.query("select user_id from public.documents where id=1")).rows[0].user_id, null);
    assert.equal((await db.query("select user_id from public.chunks where id=1")).rows[0].user_id, null);

    async function asUser(id, fn, role = "authenticated") {
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id ?? ""]);
      await db.exec(`set role ${role}`);
      try { return await fn(); } finally { await db.exec("reset role"); }
    }
    const chunks = content => [{ chunk_index: 0, content, embedding, user_id: accountA }];
    async function save(content, expected = [], pending = [], fragmentList = chunks(content)) {
      return (await db.query("select public.save_knowledge_document($1, $2::jsonb, $3::jsonb, $4::jsonb) result",
        ["Ten sam tytuł", JSON.stringify(fragmentList), JSON.stringify(pending), JSON.stringify(expected)])).rows[0].result;
    }
    const match = async () => (await db.query(`select * from public.match_chunks($1::${vectorSchema}.vector, 3)`, [JSON.stringify(embedding)])).rows;
    const a = await asUser(accountA, () => save("PRYWATNA TREŚĆ A"));
    const aVersion = (await db.query("select id, created_at::text from public.documents where id=$1", [a.documentId])).rows;
    // A's unfinished embedding cannot block B's import, or be modified through B's p_pending.
    const pendingA = (await asUser(accountA, () => db.query("insert into public.chunks(document_id, chunk_index, content) values ($1, 1, 'Pending A') returning id", [a.documentId]))).rows[0].id;
    const b = await asUser(accountB, () => save("PRYWATNA TREŚĆ B", [], [{ id: pendingA, content: "Pending A", embedding }]));
    await asUser(accountB, async () => {
      assert.deepEqual((await db.query("select user_id from public.documents")).rows, [{ user_id: accountB }]);
      assert.deepEqual((await db.query("select user_id from public.chunks")).rows, [{ user_id: accountB }]);
      const matches = await match();
      assert.equal(matches.length, 1);
      assert.equal(matches[0].content, "PRYWATNA TREŚĆ B");
      assert.equal(matches[0].similarity, 1);
      assert.deepEqual((await db.query("select * from public.documents where id=$1", [a.documentId])).rows, []);
      assert.deepEqual((await db.query("update public.documents set title='ATAK' where id=$1 returning id", [a.documentId])).rows, []);
      assert.deepEqual((await db.query("delete from public.chunks where document_id=$1 returning id", [a.documentId])).rows, []);
      await assert.rejects(db.query("insert into public.chunks(document_id, content) values ($1, 'ATAK')", [a.documentId]), { code: "42501" });
      await assert.rejects(db.query("insert into public.documents(title, user_id) values ('ATAK', $1)", [accountA]), { code: "42501" });
      await assert.rejects(db.query("update public.documents set user_id=$1 where id=$2", [accountA, b.documentId]), { code: "42501" });
      await assert.rejects(db.query("select public.delete_knowledge_document($1, $2)", [a.documentId, aVersion[0].created_at]), /knowledge_version_conflict/);
      await assert.rejects(save("ATAK", aVersion), /knowledge_version_conflict/);
    });
    assert.equal((await db.query("select embedding from public.chunks where id=$1", [pendingA])).rows[0].embedding, null);
    await asUser(accountA, async () => {
      assert.equal((await match())[0].content, "PRYWATNA TREŚĆ A");
      await assert.rejects(save("BŁĘDNE", aVersion, [], [{ chunk_index: 0, content: "BŁĘDNE", embedding: [1] }]), /knowledge_invalid_embedding/);
      assert.equal((await match())[0].content, "PRYWATNA TREŚĆ A", "Nieudana zamiana musi wycofać usunięcie poprzedniej wersji");
      const replacement = await save("NOWA TREŚĆ A", aVersion);
      assert.notEqual(replacement.documentId, a.documentId);
      assert.equal((await match())[0].content, "NOWA TREŚĆ A");
    });
    await asUser(accountB, async () => {
      const version = (await db.query("select created_at::text from public.documents where id=$1", [b.documentId])).rows[0];
      await db.query("select public.delete_knowledge_document($1, $2)", [b.documentId, version.created_at]);
      assert.deepEqual(await match(), []);
    });
    for (const role of ["anon", "service_role"]) await asUser(null, async () => {
      await assert.rejects(db.query("select * from public.documents"), { code: "42501" });
      await assert.rejects(match(), { code: "42501" });
      await assert.rejects(save("ATAK"), { code: "42501" });
    }, role);
    await asUser(null, async () => {
      assert.deepEqual(await match(), []);
      await assert.rejects(save("ATAK"), { code: "42501" });
    });
  } finally { await db.close(); }
});
