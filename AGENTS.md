<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Dostęp do danych i automatyzacja

- Endpoint dla człowieka najpierw sprawdza zalogowaną osobę; brak sesji oznacza 401 przed wywołaniem modelu.
- Świadomy wyjątek: endpointy dla automatu (cron, webhook) sprawdzają sekret z nagłówka Authorization zamiast zalogowanej osoby. Brak lub błędny sekret oznacza 401 przed pobieraniem danych, bazą i modelem. Sekretów nie umieszczamy w URL ani logach.
- Świadomy wyjątek: wspólna tabela `briefings`, bez `user_id`, korzysta wyłącznie na serwerze z `getSupabase()` i klucza secret, tak jak baza wiedzy. Odczyt na stronie wymaga wcześniejszego sprawdzenia sesji. Rozmowy, wiadomości i profile nadal używają klienta zalogowanej osoby oraz RLS.
- Proxy nie przekierowuje `/api` ani `/api/…` na logowanie; odmowę zwraca endpoint.
- Automatyzacja zapisuje wyniki w bazie i pokazuje je na stronie; nie wysyła wiadomości do innych osób ani usług.
