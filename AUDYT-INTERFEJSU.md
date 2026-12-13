# Doradca i-sofa przed pokazem

Przegląd z 13 grudnia 2026 r. obejmuje widoki dla gościa, klienta i administratora. Zachowałem dotychczasowe adresy i rozdzielenie dostępu do danych.

## Decyzje

- Nie znalazłem `PRODUKT.md` w projekcie ani w jego historii. Nazwa „Doradca i-sofa” pochodzi z README. Hasło „Znajdź mebel, który pasuje do Ciebie.”, zdjęcie sofy i kolory pochodzą ze strony powitalnej.
- Ikona karty wykorzystuje przesłany znak „i” na przezroczystym tle. W `app` nie było domyślnego `favicon.ico`. Symbol sofy w dymku pojawia się na obrazie do udostępniania i w powitaniu na czacie.
- Pierwsza wizyta korzysta z motywu urządzenia. Ręczny wybór jest zapisywany w przeglądarce. Przy zablokowanym zapisie w przeglądarce działa do czasu opuszczenia strony.
- Adres udostępniania pochodzi z `NEXT_PUBLIC_SITE_URL`, a przy braku ustawienia z `VERCEL_PROJECT_PRODUCTION_URL`. Bez obu zmiennych obowiązuje adres lokalny. Manifest otwiera zainstalowaną aplikację od `/` we własnym oknie. Aplikacja wymaga internetu.
- W `proxy.ts` publiczne wyjątki obejmują ikonę karty, ikonę Apple, obraz udostępniania i manifest. Ikony instalacyjne korzystają z publicznego folderu `/isofa/`. Logowanie, uprawnienia, filtry, limity, wywołania modelu, instrukcje agenta i zapytania do bazy pozostają poza zakresem zmian.
- Przed weryfikacją sesji serwer musi móc zwrócić przekierowanie HTTP. Dlatego komunikat ładowania pojawia się przy nawigacji, w oczekiwaniu na składniki czatu i podczas poszczególnych operacji. Po bezpośrednim wpisaniu adresu, zanim nadejdzie pierwsza odpowiedź, postęp pokazuje przeglądarka.

## Przegląd widoków i dziesięć zmian

| Nr | Miejsce | Było | Jest |
| --- | --- | --- | --- |
| 1 | Wszystkie strony | Niezależne rozmiary, kolory pól, przycisków i nagłówków. | Wspólne skale odstępów i tekstu w `app/globals.css`, kontrolki o wysokości co najmniej 44 px w formularzach, widoczny fokus, dwa motywy. |
| 2 | Powitanie `/` i `/meble` | Brak własnego zestawu metadanych. Przy szybkim użyciu Tab animacja opóźniała pokazanie aktywnego elementu. | Ikona, podgląd linku, manifest, większy kontrast wyróżnień, oznaczenia kolorów MAYA i natychmiastowe przejście do aktywnych kontrolek. |
| 3 | Logowanie i rejestracja `/login` | Formularz był słabo powiązany wizualnie z powitaniem, a wybór trybu i oczekiwanie łatwo było przeoczyć. | Spójny nagłówek, zdjęcie na dużym ekranie, wyróżniona aktywna zakładka, podpowiedzi i komunikaty po polsku. |
| 4 | Czat i analiza `/` | Pusta rozmowa dawała mało wskazówek. Techniczne nazwy trybów i czynności utrudniały odczyt. | Pytanie o sofę do 125 cm, czytelne tryby, pole tekstu przed opcjami zdjęcia i opisowe nazwy czynności. Na telefonie menu układa się w wiersze. |
| 5 | Misje `/misje` | Długie przykłady urywały się na telefonie, a stan zadania i brak wyników trudno było odróżnić. | Opis każdej misji, krótsze przykłady meblowe, czytelny wybór, etap pracy i podpowiedź po niepowodzeniu. |
| 6 | Poranny briefing `/briefings` | Pusta lista nie wyjaśniała, kiedy pojawi się treść ani kto ją zobaczy. | Informacja o wspólnej historii i pierwszym raporcie, przycisk odświeżenia, czytelne wpisy na telefonie. |
| 7 | Baza wiedzy `/upload` | Brak dokumentów, wgrywanie i odmowa dostępu miały niespójny wygląd. | Instrukcja dodania dokumentu, postęp i potwierdzenie, czytelny błąd oraz menu konta przy odmowie. |
| 8 | Profil `/profile` i historia `/history` | Puste listy i podobny wygląd zapisu oraz usuwania utrudniały wybór. | Podpowiedź, jak zacząć rozmowę i uzupełnić preferencje, oddzielone przyciski usuwania, czytelne potwierdzenia. |
| 9 | Podróże `/dashboard` i maile `/email-triage` | Długie odpowiedzi, formularze i statusy były trudne do przeskanowania na wąskim ekranie. | Spójne sekcje, zawijanie treści, postęp oraz komunikaty o braku wyniku i błędach. |
| 10 | Panel administratora | Rozbudowane tabele, wykresy i puste sekcje utrudniały pracę na telefonie. | Wspólne menu, aktywna sekcja, kolory wykresów w obu motywach, karty lub przewijanie wewnątrz tabel oraz wyjaśnienia pustych raportów. |

Panel korzysta z `/admin/dashboard`, `/admin/users` i `/admin/security`. Samo `/admin` prowadzi gościa na logowanie, a po zalogowaniu zwraca stronę 404. Zachowałem istniejące adresy zgodnie z zakresem zadania.

## Ręczna weryfikacja adresów

- [Ikona karty](http://127.0.0.1:3000/icon.png) ma 1200 × 1200 px. Przezroczystość sprawdzono w Edge także przy 16 × 16 px. Plik `app/icon.png` powstał z użyciem wbudowanego narzędzia `imagegen` i polecenia „Usuń wyłącznie białe tło. Zachowaj dokładnie czarny znak «i», kształt, położenie, proporcje, odstępy i kwadratowy kadr oryginału. PNG z przezroczystym tłem, bez obwódki i cienia.”
- [Obraz podglądu](http://127.0.0.1:3000/opengraph-image.png) ma 1200 × 630 px.
- [Manifest](http://127.0.0.1:3000/manifest.webmanifest) opisuje nazwę, kolory, ikony i start aplikacji w trybie `standalone`.
- Ikony do instalacji mają [192 px](http://127.0.0.1:3000/isofa/app-192.png) i [512 px](http://127.0.0.1:3000/isofa/app-512.png). [Ikona Apple](http://127.0.0.1:3000/apple-icon.png) ma 180 px.

## Wyniki weryfikacji

- `npm run build` i `npm run typecheck` zakończyły się powodzeniem. Wszystkie trzy testy z `npm run test:daily-limit` przeszły bez wywoływania modelu.
- W Edge przeszło 60 testów Playwright oraz osobny test briefingu na symulowanych usługach. Testy obejmują rejestrację, logowanie i wylogowanie, cofanie strony, aktualizację sesji, zablokowane konto, limity, dostęp administratora i izolację kont.
- Wszystkie 12 sprawdzonych adresów chronionych zwróciło gościowi HTTP 307 z przekierowaniem do logowania. Ikony, obraz i manifest zwróciły HTTP 200 bez sesji. Sprawdzono rzeczywiste wymiary plików PNG oraz adres HTTPS obrazu w kompilacji produkcyjnej.
- Po zmianie manifestu Chrome zgłosił zdarzenie `beforeinstallprompt`. Chrome i Edge nie zgłosiły błędów instalowalności. Testy wykonano na serwerze lokalnym w tymczasowych profilach. Nie instalowano aplikacji w systemie. Sprawdzono też kompilację z samą domeną produkcyjną przekazywaną przez Vercel, bez ręcznego ustawienia `NEXT_PUBLIC_SITE_URL`.
- 20 widoków i stanów w dwóch motywach przy 360 × 800 i 1440 × 900 px dało 80 sprawdzeń. Przejrzano też szerokości pośrednie. Nie wykryto wyjścia treści poza ekran. Osiem ostrzeżeń o szerokości na stronie powitalnej dotyczyło przyciętych ozdób w dwóch sekcjach na `/` i `/meble`. Nie powodują poziomego przewijania strony.
- Po odświeżeniu i przejściu na inną stronę zapisany wybór był widoczny od pierwszej klatki także przy przeciwnym motywie systemowym. Sprawdzono klawisz Tab z włączonymi animacjami w obu szerokościach.
- Nie sprawdzono prawdziwego logowania Google, produkcyjnej bazy i płatnych wywołań modelu. Nie publikowano strony ani nie sprawdzano pamięci podręcznej podglądów w serwisach społecznościowych. Szerokość telefonu była symulowana w Edge. Testy nie obejmowały fizycznego telefonu, Safari ani Firefoksa.

## Dodatkowy audyt wizualny strony powitalnej

`GATE: OPEN 46 (rounds used up)`

Po trzech rundach pozostało 46 uwag narzędzia `design-taste-frontend`. Są to głównie wskazówki kompozycyjne dotyczące wysokości sekcji, wyrównania, animacji i wariantów przycisków. Nie wszystkie pasują do istniejącej strony sklepu. Własne testy funkcjonalne i pomiary szerokości ekranu podano osobno.

Zachowałem układ strony produktu z fotografią, przykładem rozmowy i próbkami tkanin. Ciepły beż nawiązuje do obicia sofy, a przygaszony błękit wyróżnia wybory. Nagłówki wykorzystują Georgię, a kontrolki i teksty Manrope. Krótkie zdania zwracają się do klienta bezpośrednio i proszą o wymiary, potrzeby lub wybór. W materiałach wykorzystano dostarczone logo i dostępne zdjęcia marki. Źródła zawiera `public/isofa/sources.json`.

### Cztery uzasadnione wyjątki

- `spill` — Dymek przykładowej odpowiedzi celowo zachodzi na zdjęcie sofy. Na telefonie rozmowa znajduje się pod zdjęciem i mieści się w oknie.
- `copy-headline` — Hasło ze strony powitalnej wymienia mebel. Zachowano je też w tytule i na obrazie udostępniania, aby utrzymać spójność marki.
- `menu-toggle` — Przycisk z ikoną księżyca zmienia motyw. Nie otwiera menu i nie powinien informować o rozwinięciu nawigacji.
- `container` — CSS Modules generuje nazwę klasy .wrap z prefiksem. Strona ma wspólny kontener o ograniczonej szerokości i stałych marginesach.

### Dwie uwagi sprawdzone dodatkowo

- `focus-visible` — w Edge przy 1440 i 390 px klawisz Tab wyróżnił całą etykietę „Sofa do kawalerki” obrysem 3 px. Wewnętrzny przycisk radiowy jest wizualnie ukryty.
- `hidden-content` — po wyświetleniu rozmowy w obu szerokościach link „Znajdź sofę dla siebie” był w obszarze ekranu, miał pełną widoczność i reagował na wskazanie kursorem.

### Co pozostało do oceny

Lista podaje miejsca w kodzie i szerokości w pikselach. Nazwy klas CSS skrócono o automatyczny prefiks kompilatora.

| Grupa | Liczba | Miejsce i szerokość |
| --- | ---: | --- |
| Powiązanie ruchu z przewijaniem (`scroll-linked`) | 5 | `div.stage > figure.room > div.photo > img` (1440, 390)<br>`div.wrap.featureGrid > div:nth-of-type(1) > ul.criteria > li:nth-of-type(1)` (1440, 390)<br>`section#jak-to-dziala` (1440, 390)<br>`section#dla-kogo > div.wrap.gallery > figure > div.photos` (1440, 390)<br>`section#rozmowa > svg.threads` (1440, 390) |
| Sposób pojawiania się treści (`scroll-reveal`) | 8 | `section#doradca > div.wrap` (1440, 390)<br>`section#mozliwosci > div.wrap.featureGrid > div:nth-of-type(1)` (1440, 390)<br>`section#mozliwosci > div.wrap.featureGrid > div:nth-of-type(2)` (1440, 390)<br>`section#jak-to-dziala > div.wrap` (1440, 390)<br>`section#dla-kogo > div.wrap.gallery` (1440, 390)<br>`section#pytania > div.wrap.answers` (1440, 390)<br>`section#rozmowa > div.wrap` (1440, 390)<br>`section#start > div.wrap.heroInner > div.stage > figure.example` (390) |
| Brak rozpoznanej ilustracji (`no-visual`) | 2 | `section#doradca` (1440, 390)<br>`section#jak-to-dziala` (390) |
| Odmiany przycisków (`button-styles`) | 3 | `jeden ekran` (1440, 390)<br>`strona` (1440, 390)<br>`section#start > div.wrap.heroInner > div.intro > a.cta` (1440, 390) |
| Sformułowanie nagłówka (`copy-headings`) | 1 | `h2#result-title` (1440) |
| Wyrównanie górnej krawędzi (`top-stagger`) | 1 | `section#mozliwosci > div.wrap.featureGrid` (1440) |
| Położenie podpisów (`visual-caption`) | 2 | `div.wrap.heroInner > div.stage > figure.room > figcaption.measure` (1440)<br>`section#dla-kogo > div.wrap.gallery > figure > figcaption.controls` (1440) |
| Układ pytań (`section-tile`) | 1 | `section#pytania` (1440, 390) |
| Zaznaczenie klawiaturą (`focus-visible`) | 1 | `div.wrap.gallery > fieldset.choices > label:nth-of-type(1) > input` (1440) |
| Brak wyróżnionej animacji (`moment-none`) | 1 | `strona` (1440) |
| Widoczność w trakcie animacji (`hidden-content`) | 1 | `div.reply > div > div.followUp > a.continueLink` (1440) |
| Wysokość sekcji (`section-height`) | 5 | `div.page > footer.footer` (1440)<br>`section#rozmowa` (1440)<br>`section#doradca` (1440)<br>`section#mozliwosci` (1440)<br>`section#jak-to-dziala` (1440) |
| Odstępy w sekcji (`section-air`) | 1 | `section#rozmowa` (1440) |
| Widoczność sąsiednich sekcji (`one-section`) | 3 | `h2#result-title` (1440)<br>`h2#steps-title` (1440)<br>`section#jak-to-dziala` (1440) |
| Nagłówki widoczne jednocześnie (`one-heading`) | 1 | `h2#features-title` (1440) |
| Wyrównanie do kontenera (`container-edges`) | 8 | `section#doradca` (1440)<br>`div.page` (1440)<br>`section#start` (1440)<br>`div.wrap.heroInner > div.stage > figure.example > figcaption` (1440)<br>`div.stage > figure.room > figcaption.measure > span:nth-of-type(2)` (1440)<br>`h2#steps-title` (1440)<br>`h2#steps-title > span` (1440)<br>`section#dla-kogo > div.wrap.gallery > figure > div.photos` (1440) |
| Proporcje kolumn (`split-pair`) | 2 | `section#start > div.wrap.heroInner` (1440)<br>`section#pytania > div.wrap.answers` (1440) |

Narzędzie zgłosiło również 26 ostrzeżeń. Dwie uwagi do tekstu przycisków dotyczą rozpoznawania polskich czasowników i linków prowadzących do tej samej rejestracji. „Włącz ciemny motyw”, „Zaloguj się”, „Zacznij za darmo”, „Znajdź sofę dla siebie” i „Załóż konto” zaczynają się od czasowników. „Zacznij za darmo” pozostaje głównym wezwaniem na powitaniu, a „Załóż konto” nazywa pierwszy krok instrukcji.

Narzędzie błędnie rozpoznało język polski i odnośnik „Przejdź do treści”. Po tym audycie dodano osobny znacznik koloru paska przeglądarki, zgodny z polem `theme_color` manifestu.

Oddzielnego pomiaru wydajności na urządzeniu mobilnym ani pełnego audytu dostępności nie wykonywano.
