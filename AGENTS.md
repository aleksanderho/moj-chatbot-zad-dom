<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Dostęp do danych i automatyzacja

- Endpoint dla człowieka najpierw sprawdza zalogowaną osobę; brak sesji oznacza 401 przed wywołaniem modelu.
- Świadomy wyjątek: endpointy dla automatu (cron, webhook) sprawdzają sekret z nagłówka Authorization zamiast zalogowanej osoby. Brak lub błędny sekret oznacza 401 przed pobieraniem danych, bazą i modelem. Sekretów nie umieszczamy w URL ani logach.
- Świadomy wyjątek: wspólna tabela `briefings`, bez `user_id`, korzysta wyłącznie na serwerze z `getSupabase()` i klucza secret. Odczyt na stronie wymaga wcześniejszego sprawdzenia sesji. Baza wiedzy (`documents`, `chunks` i jej funkcje RPC), rozmowy, wiadomości i profile używają klienta zalogowanej osoby oraz RLS.
- Proxy nie przekierowuje `/api` ani `/api/…` na logowanie; odmowę zwraca endpoint.
- Świadomy wyjątek: `api_usage` ma RLS bez polityk. Wspólny licznik limitu odczytuje i zapisuje wyłącznie serwer przez `getSupabase()` i klucz secret, po sprawdzeniu sesji. Atomowe RPC `reserve_api_usage` jest dostępne tylko dla `service_role`. Limit sprawdzamy przed walidacją i płatnymi usługami; awaria licznika oznacza odmowę. Cron i webhook korzystają z sekretu i nie zużywają limitu użytkownika.
- Notatki agenta przechowujemy wyłącznie w tabeli `notes`, przez tego samego klienta zalogowanej osoby co profil, nigdy kluczem secret ani w pamięci serwera. Sesję sprawdza serwer; model nie wybiera właściciela. INSERT zawiera tylko `content`, baza nadaje `user_id` przez `auth.uid()`, a RLS ogranicza zapis i odczyt do własnych wierszy.
- Automatyzacja zapisuje wyniki w bazie i pokazuje je na stronie; nie wysyła wiadomości do innych osób ani usług.

## Tokeny i panel bezpieczeństwa

- `api_usage` i `security_events` mają RLS bez polityk; zapis, odczyt i RPC tylko na serwerze przez `getSupabase()` i klucz secret. `reserve_api_usage`, `record_security_event`, `security_dashboard` i `warsaw_day_bounds` są dostępne wyłącznie dla `service_role`. Migracja: `supabase/migrations/20261208_tokens_security.sql`.
- `checkRateLimit` sprawdza niezależnie limit godzinowy (`RATE_LIMIT_PER_HOUR`, domyślnie 50) i dzienny (`DAILY_TOKEN_LIMIT`, domyślnie 10000). Dobę wyznacza baza od północy `Europe/Warsaw`, także przy zmianie czasu. Odmowa 429 zawiera czas odnowienia, a awaria licznika oznacza 503 przed modelem.
- Wstępna rezerwacja przed walidacją jest pierwszym wierszem użycia; odrzucone żądania nadal zużywają limit godzinowy. Każde kolejne wywołanie SDK (również embedding i obraz) rezerwuje własny wiersz i ponownie sprawdza oba limity. Jedna rozmowa `streamText` zapisuje łączne użycie wszystkich kroków w jednym wierszu.
- Endpointy użytkowników muszą korzystać z `withUser`, który wiąże kontekst rozliczeń z serwerowo sprawdzonym `Request`. Generowanie tekstu, obrazów i embeddingów korzysta z `lib/model-usage.ts`; `streamText` używa `modelUsage` oraz `onStepFinish` i `onFinish`. Nie wolno omijać tego przez bezpośredni SDK w nowych ścieżkach użytkownika. Cron i webhook nadal korzystają z surowego SDK i sekretu, poza limitami użytkowników.
- Uzupełniamy ten sam wiersz nazwą modelu i rzeczywistymi tokenami SDK: tekst `totalUsage.inputTokens/outputTokens`, obraz `usage.inputTokens/outputTokens`, embedding `usage.tokens` na wejściu i 0 na wyjściu. Liczymy także odpowiedzi zatrzymane przez filtr; zachowujemy zużycie zakończonych kroków przerwanej rozmowy. Brak danych od dostawcy to NULL, nigdy oszacowanie. Limit sprawdza już zgłoszone zużycie; trwające wywołania mogą przekroczyć próg.
- `security_events` zawiera wyłącznie identyfikator i e-mail zweryfikowanej osoby, rodzaj zdarzenia oraz krótki stały powód. Nigdy treść rozmowy, odrzuconą wiadomość/dokument, argumenty narzędzia, odpowiedź modelu ani sekret. Zapisujemy odmowy filtrów i dostępu administratora. Baza deduplikuje przekroczenia limitu na osobę i rodzaj przez 10 minut, również przy równoległych żądaniach.
- `/` pokazuje niezalogowanej osobie stronę i-sofa z meblami bez odczytów danych aplikacji i bez wywołań modelu. Po sprawdzeniu sesji zalogowana osoba widzi czat. `/meble` udostępnia tę samą publiczną stronę także po zalogowaniu; link prowadzi do niej z menu czatu. Pozostałe strony aplikacji wymagają logowania. Publiczne zdjęcia i fonty w `/isofa/` są wyłączone z proxy sesji.
- Projekt dotyczy doradcy sklepu i-sofa z meblami tapicerowanymi. Strona opisuje sofy, narożniki, fotele i tkaniny; nie promuje nauki tworzenia aplikacji. Źródła zdjęć, logo i fontów zapisujemy w `public/isofa/sources.json`. Nie wpisujemy niepotwierdzonych cen, dostępności ani deklaracji synchronizacji katalogu. Publiczny przykład rozmowy jest statyczny; właściwe wywołanie modelu następuje dopiero po działaniu zalogowanej osoby.
- `/admin/security` sprawdza na serwerze sesję i e-mail w `ADMIN_EMAILS` przed odczytem danych. Osoba bez sesji jest przekierowana na logowanie przez proxy i niezależnie przez stronę. Zalogowana osoba bez uprawnień widzi „Brak dostępu”, a próba trafia do dziennika. Link „Bezpieczeństwo” w czacie widzi tylko administrator; ukrycie linku nie zastępuje autoryzacji serwerowej. Panel pokazuje 50 ostatnich zdarzeń, dzisiejsze przekroczenia i top 20 osób według tokenów; daty i zakres dnia są polskie, bez publicznego cache.
- Panel wymaga także migracji `supabase/migrations/20261208_tokens_security_panel.sql`. RPC `security_dashboard(integer)` przyjmuje serwerowy `DAILY_TOKEN_LIMIT`; alert 80% obejmuje wszystkich użytkowników powyżej progu, niezależnie od top 20 i odmów wywołań. Początek dnia, odnowienie i czas odliczania pochodzą z bazy; odliczanie odświeża panel po północy. Test bez modelu: `npm run test:daily-limit`.
