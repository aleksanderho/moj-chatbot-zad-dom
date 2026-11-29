import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migration = await readFile(new URL('../supabase/migrations/20261129_assign_legacy_data.sql', import.meta.url), 'utf8');
const a = '11111111-1111-4111-8111-111111111111';
const b = '22222222-2222-4222-8222-222222222222';
async function database() {
  const db = new PGlite();
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    insert into auth.users values ('${a}', '69ogang69@gmail.com'), ('${b}', 'other@example.test');
    create table public.conversations (id int primary key, title text, user_id uuid references auth.users);
    create table public.messages (id int primary key, conversation_id int references public.conversations, content text, user_id uuid references auth.users);
    create table public.documents (id int primary key, title text, user_id uuid references auth.users);
    create table public.chunks (id int primary key, document_id int references public.documents, content text, user_id uuid references auth.users);
    create table public.user_profiles (id int primary key, name text, preferences jsonb, user_id uuid unique references auth.users);
    insert into public.conversations values (1,'Stara rozmowa',null), (2,'Prywatna B','${b}');
    insert into public.messages values (1,1,'Stara wiadomość',null), (2,2,'Prywatna B','${b}');
    insert into public.documents values (1,'Stary dokument',null), (2,'Prywatny B','${b}');
    insert into public.chunks values (1,1,'Stary fragment',null), (2,2,'Prywatny B','${b}');
    insert into public.user_profiles values
      (1,'Alicja','{"miasto":"Warszawa"}',null),
      (2,'Jan','{"miasto":"Kraków"}','${b}');
  `);
  return db;
}
const tables = ['conversations', 'messages', 'documents', 'chunks', 'user_profiles'];
async function snapshot(db) {
  return Object.fromEntries(await Promise.all(tables.map(async table => [table, (await db.query(`select * from public.${table} order by id`)).rows])));
}

test('stare dane trafiają do konta ustalonego przez e-mail; cudze wiersze i ponowienie bez zmian', async () => {
  const db = await database();
  try {
    const before = await snapshot(db);
    await db.exec(migration);
    const after = await snapshot(db);
    for (const table of tables) {
      assert.deepEqual(after[table][0], { ...before[table][0], user_id: a });
      assert.deepEqual(after[table][1], before[table][1]);
    }
    await db.exec(migration);
    assert.deepEqual(await snapshot(db), after);
  } finally { await db.close(); }
});

test('scalenie zgodnego starego profilu z profilem konta zachowuje wszystkie fakty', async () => {
  const db = await database();
  try {
    await db.exec(`insert into public.user_profiles values (3,'Alicja','{"jezyk":"polski"}','${a}')`);
    await db.exec(migration);
    const profiles = (await db.query('select * from public.user_profiles order by id')).rows;
    assert.equal(profiles.length, 2);
    assert.deepEqual(profiles.find(row => row.user_id === a).preferences, { miasto: 'Warszawa', jezyk: 'polski' });
    assert.equal(profiles.find(row => row.user_id === b).name, 'Jan');
  } finally { await db.close(); }
});

for (const [label, setup, expected] of [
  ['brak konta docelowego', `update auth.users set email='missing@example.test' where id='${a}'`, /dokładnie jednego konta/],
  ['konflikt imienia', `insert into public.user_profiles values (3,'Anna','{}','${a}')`, /Konflikt starego/],
  ['konflikt preferencji', `insert into public.user_profiles values (3,'Alicja','{"miasto":"Gdańsk"}','${a}')`, /Konflikt starego/],
  ['cudzy właściciel wiadomości', `update public.messages set user_id='${b}' where id=1`, /Niezgodni właściciele rozmowy/],
  ['cudzy właściciel fragmentu', `update public.chunks set user_id='${b}' where id=1`, /Niezgodni właściciele dokumentu/],
  ['brak migracji wiedzy', 'alter table public.chunks drop column user_id', /najpierw wykonaj/],
]) test(`wycofanie całej migracji: ${label}`, async () => {
  const db = await database();
  try {
    await db.exec(setup);
    const before = await snapshot(db);
    await assert.rejects(db.exec(migration), expected);
    await db.exec('rollback');
    assert.deepEqual(await snapshot(db), before);
  } finally { await db.close(); }
});
