---
title: Jak to działa
description: Które soczewki ruszają przy danej zmianie, co robi scanner, jak uwagi są ponownie oceniane i scalane w jeden raport i jak powstaje menu poprawek.
group: concepts
sidebar:
  order: 3
---

Ta strona prowadzi jedno review od zmienionych plików do menu poprawek.
Jest dla tych, którzy chcą wiedzieć, dlaczego soczewka ruszyła albo nie, skąd uwaga ma swoją wagę i dlaczego poprawka trafiła do tej, a nie innej opcji menu.
Jak uruchomić review, opisuje [przewodnik po start-cr](/pl/plugins/code-review/start-cr/).

## Przebieg

Review raz ustala wszystko, co jest wspólne dla soczewek, potem rozdziela pracę, a na końcu zbiera wyniki w jednym miejscu:

```mermaid
flowchart LR
  Scope[Zakres] --> Conv[Konwencje]
  Conv --> Set[Aktywne soczewki]
  Set --> S1[Scanner: soczewka 1]
  Set --> S2[Scanner: soczewka 2]
  Set --> SN[Scanner: soczewka N]
  S1 --> Merge[Scalanie i ocena]
  S2 --> Merge
  SN --> Merge
  Merge --> Report[Jeden raport]
  Report --> Menu[Menu poprawek]
```

Rysunek 1. Jedno review, od zmienionych plików do menu poprawek

1. **Zakres.** Lista plików powstaje raz, a każdy scanner dostaje wycinek tej samej listy.
2. **Konwencje.** Reguły projektu są czytane raz, do jednej notatki, którą dostaje każdy scanner.
3. **Aktywne soczewki.** O tym, które soczewki ruszają, decyduje wejście. Ty ich nie wybierasz.
4. **Skan.** Na każdą aktywną soczewkę przypada jeden agent scanner. Wszystkie oceniają zmianę równolegle i zapisują uwagi do pliku.
5. **Scalanie i ocena.** Orkiestrator zbiera pliki soczewek, usuwa duplikaty, ponownie ocenia wagę według jednej tabeli i składa jeden raport.
6. **Menu poprawek.** Jedno pytanie pokazuje poprawki pocięte według ryzyka i pyta, jak je zacommitować.

## Soczewki

Soczewka to jeden zestaw spisanych reguł.
Jest ich czternaście: dziewięć rusza przy każdej zmianie kodu, cztery zależą od wejścia, a jedna od projektu.

| Soczewka | Kiedy rusza | Czego szuka |
|---|---|---|
| comments | zawsze | Komentarzy, które opowiadają kod, cytują zgłoszenia albo inne pliki, przeczą kodowi albo go przeżyły, usprawiedliwiają skrót, zapisują decyzję, której miejsce jest w ADR, albo ich brakuje tam, gdzie decyzja wymaga wyjaśnienia. |
| readability | zawsze | Zagnieżdżeń, które spłaszczyłby guard clause, nienazwanych magicznych wartości, funkcji robiących kilka rzeczy, helperów nie w kolejności czytania. |
| naming & module | zawsze | Nazw ukrywających intencję, zapytań zmieniających stan, importów w złą stronę, helperów dublujących te, które repozytorium już ma. |
| objects & patterns | zawsze, oprócz zmian samego kodu infrastruktury albo arkuszy stylów | Niedokończonych obiektów, wystawionych wewnętrznych kolekcji, metod na złym obiekcie, powtarzanych switchy po typie. |
| simplicity & types | zawsze | Duplikacji, która składa się w jeden kształt, kodu dłuższego niż jego idea, zbędnych rzutowań, martwego kodu. |
| tests | w zmianie są pliki testów albo źródeł inne niż arkusze stylów | Testów, które nie powinny istnieć albo które zmiana uczyniła zbędnymi, testów odtwarzających implementację albo dublujących inny test, nazw scenariuszy opowiadających wywołania, testów, które nie sprawdzają tego, co obiecuje ich nazwa, albo przeszłyby po odwróceniu nowej decyzji, i gwarancji bezpieczeństwa lub kontraktu, ścieżki rollbacku albo kryterium specu, do których nie sięga żaden test. |
| correctness | zawsze | Warunków wybierających złą gałąź, nieobsłużonych przypadków, błędów o jeden, połkniętych błędów, wyścigów, złamanych kontraktów wywołań, obliczeń zwracających złą wartość. |
| regressions | zmiana modyfikuje albo usuwa plik, a nie tylko dodaje nowe | Zachowania, które trzymały usunięte linie, a nowy kod je gubi (guardu, statusu błędu, przyjmowanego wejścia, efektu ubocznego, wartości domyślnej), i niezmienionych wywołujących zmodyfikowanej funkcji, komponentu albo route'a, którym zmiana teraz coś psuje; czyta ich o jeden krok dalej. |
| security | zawsze | Sekretów w źródłach, injection, brakujących kontroli dostępu, niewalidowanego wejścia, niebezpiecznych ustawień, poszerzonego dostępu, w kodzie, politykach i workflowach CI. |
| coherence | zawsze | Dwóch artefaktów opisujących to samo inaczej: dokumentacji, kontraktów, zacommitowanych generowanych klientów, migracji albo konfiguracji niezgodnych z kodem, dokumentacji spoza zmiany, która wciąż wymienia to, co zmiana usunęła, zmiany zachowania bez changesetu w repo używającym Changesets, albo kodu łamiącego regułę z przyjętego ADR-a lub `CONTEXT.md`. |
| assumptions | zawsze | Kodu, który polega na zachowaniu biblioteki, runtime'u, CI albo platformy sprzecznym z zainstalowanym źródłem lub zablokowaną wersją, i dublerów testowych, do których prawdziwa zależność by nie pasowała. |
| performance | w zmianie jest kod wykonywalny | Wywołań N+1, nieograniczonych pobrań, blokujących wywołań na ścieżkach async, zbędnych renderów Reacta, zapytań po nieindeksowanych kolumnach. |
| spec | wskazano spec | Linii specu, których nic nie implementuje, implementacji błędnych albo częściowych, zachowań, o które spec nie prosił, i linii specu wciąż opisujących to, co zastąpiło zatwierdzone odstępstwo. |
| hookify | projekt ma reguły hookify | Dodanych linii, przed którymi własne reguły `file` projektu w [hookify](/pl/plugins/hookify/) by ostrzegły albo które by zablokowały, odtworzonych na diffie. |

Tabela 1. Czternaście soczewek i kiedy każda rusza

### Jak wejście je włącza

- **tests** rusza, gdy w zmianie jest plik testu albo źródła inny niż arkusz stylów. Czyta oba rodzaje, bo zmiana źródła może sprawić, że stary test traci sens, a nowa gwarancja zostaje bez testu.
- **regressions** rusza, gdy zmiana modyfikuje albo usuwa plik. Jest wyłączona, gdy każdy oceniany plik został dodany, bo nowy plik nie ma usuniętych linii ani istniejących wywołujących.
- **performance** rusza, gdy w zmianie jest kod wykonywalny. Testy, helpery testowe, kod infrastruktury, arkusze stylów, pliki `.sh` i moduły `*.config.*` się nie liczą.
- **spec** rusza, gdy `--spec` wskazuje czytelny lokalny plik albo gdy przyjmiesz spec znaleziony przez review w zmianie.
- **hookify** rusza, gdy folder `.claude/` checkoutu zawiera pliki reguł hookify (`hookify.*.rule.md` albo `hookify.*.local.md`) z co najmniej jedną włączoną regułą dla edycji plików. Uwaga z reguły `block` ma wagę `high`, z każdej innej `medium`.
- **objects & patterns** jest wyłączona, gdy w zmianie jest tylko kod infrastruktury albo arkusze stylów, bo jej reguły nie mają tam odpowiednika.
- **Soczewka bez własnych plików jest wyłączona.** Zmiana samych polityk dostępu uruchamia tylko security, assumptions i coherence. Zmiana samych dokumentów, changesetów albo danych konfiguracyjnych uruchamia tylko coherence, która czyta z repozytorium kod opisywany przez każde twierdzenie.

Gdy spec jest aktywny, każda z tych soczewek rusza razem ze spec.

### Jak typy zmian je zawężają

Gdy ustawisz [opcję](/pl/plugins/code-review/reference/#opcje-pluginu) `decision_backend`, model decyzyjny nadaje typ każdemu zmienionemu plikowi źródłowemu, zanim ruszą soczewki.
Czyta ścieżkę pliku, jego diff i pierwsze 60 linii.
Potem soczewka pomija pliki źródłowe, których typu jej reguły nie potrafią ocenić:

| Soczewka | Pomija pliki źródłowe typu |
|---|---|
| correctness, regressions, security, assumptions | presentation-only: diff samego markupu, stylów albo tekstów, który nie dodaje wypisywania surowego HTML |
| performance | tooling (konfiguracja buildu, lintera i testów, skrypty deweloperskie, codegen), presentation-only |
| objects & patterns | migracje |

Tabela 2. Która soczewka pomija który typ zmiany

Plik jest pomijany tylko przy pewnej odpowiedzi.
Plik, co do którego model nie jest pewny albo na który nie odpowiedział, trafia do każdej soczewki jak dotąd.
Typy UI, serwer i baza danych nigdy nie pomijają pliku.
Soczewka bez plików jest wyłączona, a podsumowanie podaje typy, które ją opróżniły.
Tally w raporcie liczy soczewki, które ruszyły (`Lenses: L of 14`), i wymienia każdą, która nie ruszyła, z powodem.

### Co czyta każda soczewka

Każdy oceniany plik dostaje rodzaj: `source`, `test`, `iac` albo `policy`.
Testy dostają wszystkie soczewki oprócz performance.
Pliki HTML, Svelte i Astro liczą się jako źródło.
Arkusze stylów (`.css`, `.scss`, `.sass`, `.less`) też, ale pomijają je tests, objects & patterns i performance.
Polityki dostępu (`*.rego`, `*.cedar`, manifesty Cerbos i RBAC Kubernetesa, pliki polityk IAM), `CODEOWNERS` i pliki workflowów CI trafiają tylko do security, assumptions, coherence i spec.
Usunięte pliki trafiają tylko do regressions, tests, coherence, security i spec, które oceniają usunięcie; soczewka, której zostają same usunięte pliki, jest wyłączona.

JSON, lockfile'e, pliki wygenerowane albo zminifikowane, Markdown, `.txt`, `.sql`, `.prisma` i statyczna konfiguracja, np. `.yaml`, `.toml`, `.ini` i `.env`, są pomijane i wymienione w linii `Skipped` raportu.
Plik typu, którego review nie zna, też jest pomijany, z powodem `unlisted type`.
Dwie soczewki i tak je czytają:

- **coherence** czyta każdy pominięty plik oprócz [odrzuceń](/pl/plugins/code-review/start-cr/#odrzucenie-uwagi), lockfile'i, wygenerowanego kodu i prawdziwych plików `.env`, bo README, migracja albo plik compose to jedna ze stron niezgodności, których szuka.
- **spec** zestawia spec z każdym zmienionym plikiem oprócz odrzuceń, także pominiętym, bo linia specu często opisuje właśnie workflow albo manifest.

Prawdziwy plik `.env` nigdy nie jest czytany.
Obie soczewki szukają w nim tylko nazw kluczy, nigdy wartości.

## Jeden scanner na soczewkę

Każda aktywna soczewka działa jako osobny agent `code-review:scanner`.
Scanner wywołuje skill `cr-scan`, czyta plik reguł swojej soczewki, ocenia zmianę i zapisuje wynik do `<lens>.md` w katalogu kontekstu review.

- **Widzi tylko to, co przygotowało review.** Scanner nie ładuje `CLAUDE.md`. Konwencje projektu dostaje jako `conventions.md`, tę samą notatkę co każda soczewka.
- **Ma tylko narzędzia potrzebne soczewce:** Skill, Read, Grep, Glob, Bash i Write. Niczego nie edytuje w checkoucie i nie uruchamia agentów.
- **Działa na modelu twojej sesji.** `start-cr` nie podaje scannerom modelu.
- **Przekazuje wątpliwości dalej, zamiast je porzucać.** Trzy kanały boczne niosą to, czego scanner nie rozstrzygnie sam: `HANDOFF` dla problemu innej soczewki, wpis `CANDIDATES`, gdy dopasowanie reguły jest niepewne, i znacznik `(verify)`, gdy trzeba sprawdzić sam fakt.

Osobne scannery to sedno.
Każdy czyta zmianę niezależnie, więc gdy kilka trafia w ten sam kod, ta zgodność coś znaczy.

### Jak czyta dużą zmianę

Jedno wywołanie narzędzia zwraca ograniczoną ilość tekstu, a długi diff może po cichu stracić środek.
Dlatego review najpierw dzieli zmianę na numerowane części po najwyżej 24 000 bajtów, a każda soczewka czyta wszystkie części, w których są jej pliki.

Każda część kończy się losowym kodem potwierdzenia, który scanner przepisuje do swojego wyniku.
Przed scaleniem skrypt porównuje kody, a `Tally` raportu podaje wynik: `Lines: 3,410 of 3,410 changed lines read by every lens that owns them`.
Scanner, który pominął część, wraca, żeby ją przeczytać. Jeśli nadal czegoś brakuje, `Tally` oznacza tę soczewkę jako niepełną.

Kod pokazuje, że koniec części dotarł do scannera, a nie to, jak uważnie przeczytał linie.
Skrypty wymagają `node`. Bez niego scannery czytają diff plik po pliku, a `Tally` mówi `not measured`.

### Skąd wie, co jest nowe

Po każdym raporcie review zapisuje dla brancha jeden mały plik: hash zmiany w każdym pliku, soczewki, które ją przeczytały, i uwagi nadal otwarte.
Następne review liczy hashe od nowa. Plik jest nowy dla soczewki, gdy jego hash jest inny albo gdy ta soczewka ostatnio nie przeczytała go do końca.

Hash pomija numery linii i identyfikatory commitów, więc rebase niczego nie zmienia, tak samo jak zacommitowanie pracy, którą review widziało przed commitem.
Wszystkie worktree repozytorium mają wspólną historię. Pull request oceniany przez `--pr` ma własną.
Bez `node` historia nie powstaje i każde review obejmuje całość.

## Konwencje wyciszają, standardy tworzą uwagi

Zanim ruszy jakakolwiek soczewka, review czyta reguły twojego projektu.
Są dwa rodzaje plików:

- **Pliki, które tylko usuwają uwagi:** `CLAUDE.md` i `AGENTS.md` (w katalogu głównym i w każdym katalogu aż do ocenianego pliku), `CONTRIBUTING.md`, `.cursor/rules` i `.claude/rules/*.md`. Gdy któryś opisuje styl, review przestaje go zgłaszać. Jedyny wyjątek to jawna reguła o tym, co projekt testuje i na jakim poziomie: soczewka tests może zgłosić nowy test, który z niej wypada.
- **Pliki, które tworzą uwagi:** `CODING_STANDARDS.md` w katalogu głównym repozytorium i ignorowany przez gita `CODING_STANDARDS.local.md` obok niego. Jawna reguła z tych plików staje się uwagą `standards`, która ją cytuje.

Zapisy decyzji też tworzą uwagi.
Soczewka coherence zgłasza kod łamiący regułę z przyjętego ADR-a, `CONTEXT.md` albo dokumentu decyzji w zmianie.
Pełne zasady są w [dokumentacji referencyjnej](/pl/plugins/code-review/reference/#pliki-projektu-czytane-przez-review).

## Centralna ponowna ocena

Scannery oceniają kod; orkiestrator decyduje, co zostaje.
Scala pliki soczewek przez te kontrole:

1. **Czy każda soczewka dostarczyła wynik.** Brak pliku soczewki, plik bez nagłówka `Lens:` albo plik, który przedstawia się jako lista częściowa, oznacza soczewkę, która się nie zgłosiła. Review uruchamia ją ponownie i nigdy nie scala z pominięciem luki.
2. **Odłożenie odrzuconych.** Uwaga, która pasuje do [odrzuconej](/pl/plugins/code-review/start-cr/#odrzucenie-uwagi), trafia do `Not flagged`. Listę odrzuconych czyta tylko ten krok.
3. **Duplikaty.** Gdy dwie uwagi wskazują ten sam kod, z dowolnych soczewek, każda jest najpierw ponownie oceniona, a zostaje ta, której reguła daje najwyższą wagę.
4. **Zbieżność.** Uwaga, do której kilka soczewek doszło niezależnie, prowadzi swój plik. Zbieżność podnosi pewność i kolejność, nigdy wagę.
5. **Każdy handoff i kandydat dostaje miejsce.** Staje się ocenioną uwagą, łączy się z inną albo trafia do `Not flagged` z powodem.
6. **Każdy znacznik `(verify)` zostaje rozstrzygnięty** przez przeczytanie kodu. Obalona uwaga wypada z adnotacją.
7. **Każda waga jest oceniana ponownie** według jednej głównej tabeli 79 reguł. Ocena scannera to pierwsze podejście; trafia dalej wiersz z tabeli.
8. **Ocena poprawki, nie tylko uwagi.** Poprawka, która zmieniłaby to, co widzą wywołujący, przeczyłaby innej poprawce albo stworzyłaby kolejną uwagę, trafia do przechodzenia strukturalnego albo zostaje tylko do raportu.

W `correctness`, `regressions`, `security`, `coherence` i `assumptions` uwaga jest oczyszczana tylko na podstawie zacytowanej linii, która ją obala, nigdy przez „pasuje do istniejącego wzorca”.
Oczyszcza ją też twoje odrzucenie, ale nie w `security`.
Uwaga, której merge nie potrafi ani potwierdzić, ani obalić, zostaje w raporcie jako punkt tylko do raportu, oznaczony `(unconfirmed — …)`.

Krok 5 jest publikowany jako jedna policzona linia nad raportem, na przykład `Reconciliation: 3 handoffs + 2 candidates → 2 merged · 1 own bullet · 0 boy-scout · 2 Not flagged; 0 primary dropped · 1 passed on`.
Liczby muszą się zgadzać, więc zgubiony wpis widać od razu.

## Co wykryły skanery z twojego CI

Gdy workflow projektu na GitHubie uruchamia Gitleaks, zizmor albo OSV-Scanner, raport wymienia pod `Static scanners`, co znalazły w zmienionych plikach.
Review samo żadnego z nich nie uruchamia. Pyta przez `gh` o alerty code scanning, potem o artefakt SARIF z przebiegu na sprawdzanym commicie, a na końcu o wynik joba.

Ten blok służy do czytania: jego trafienia nie są uwagami i menu poprawek ich nie proponuje.
Trafienie w ten sam kod co uwaga `security` potwierdza tę uwagę.
Wynik starszego commita jest tak oznaczony, a skaner, którego wyników nie da się odczytać, widnieje jako pominięty, z powodem.
Merge pobiera wyniki, gdy każda soczewka już dostarczyła swoje, więc żadna się nimi nie sugeruje.

Wynik Gitleaks może cytować znaleziony sekret, dlatego zostają tylko reguła, waga, ścieżka i linia.

## Jedno menu poprawek

Każda zachowana uwaga dostaje jedną klasę ryzyka poprawki: `safe`, `structural` albo `report-only`.
Menu pokazuje te klasy jako opcje, najwyżej cztery i tylko te, w których są uwagi:

- **Bezpieczne poprawki** są mechaniczne i łatwe do sprawdzenia wzrokiem. Poprawka, która zmienia sygnaturę, edytuje drugi plik, tworzy moduł albo dodaje import, nigdy nie jest bezpieczna.
- **Poprawki strukturalne** przenoszą albo usuwają kod. Przechodzisz je po jednej i każda wymaga osobnego „tak”, chyba że rozstrzygnie ją [model decyzyjny](/pl/plugins/code-review/start-cr/#model-odpowiada-na-pytania-o-poprawki).
- **Poprawki security nigdy nie są bezpieczne.** Nawet najmniejsze zmieniają zachowanie na granicy.
- **Uwagi ze specu są tylko do raportu.** Brakujące wymaganie to praca do wykonania, nie edycja. Wyjątkiem jest zweryfikowana błędna implementacja, którą naprawia jedna edycja.
- **Niepotwierdzona uwaga jest tylko do raportu** i nigdy nie trafia do nagłówka.
- **Część poprawek coherence i assumptions jest tylko do raportu**: tam, gdzie racja może leżeć po stronie, którą poprawka by przepisała, albo gdy poprawka leży poza repozytorium, np. podbicie zależności.

Przy `--auto` i `--fullAuto` te same klasy decydują, [co wchodzi bez menu](/pl/plugins/code-review/start-cr/#poprawki-bez-menu).

Przed pierwszą edycją raport i twój wybór trafiają do pliku w katalogu roboczym sesji, więc długie przechodzenie poprawek przetrwa kompakcję kontekstu.

## Co zostaje na dysku

| Ścieżka | Co zawiera |
|---|---|
| katalog kontekstu, w katalogu roboczym sesji | `scope.json` (pliki, rodzaje, baza, zestaw soczewek), `conventions.md`, `standards.md`, zmianę w `parts/` z indeksem `parts.json` i jeden `<lens>.md` na scanner. Przy historii review także `digests.json` i `earlier.json`. Obowiązujące odrzucenia są w `dismissed.json`, a dodawane przez ciebie w `dismiss.json`. Wyniki skanerów z CI są w `ci-scanners.json`. |
| `cr-report.md`, w katalogu kontekstu | Złożony raport, twój wybór i znacznik przy każdej poprawce, gdy wchodzi. |
| `<repo>.worktrees/cr-pr-<number>` | Przy `--pr`, gdy checkout nie stoi na headzie pull requesta. Usuń go przez `git worktree remove`. |
| `<repo>.worktrees/cr-stack-<commit>` | Przy `--stack`, gdy checkout nie stoi na szczycie stosu albo ma niezacommitowane zmiany. Usuwa się go tak samo. |
| plik szkicu review | W trybie reviewera treść żądania do review na GitHubie, zostawiona, gdy wybierzesz brak publikacji. |
| `~/.cache/code-review/<repo>-<hash>/<branch>.json` | Co ostatnie review brancha przeczytało i zostawiło otwarte: uwagi z ich tekstem, a zamiast kodu hashe. Plik nieużywany od 60 dni jest usuwany. |
| `.ai/code-review/dismissed/<plik>-<reguła>.md` | Jedna odrzucona uwaga: jej reguła, pierwsza linia kodu, hash całości, twoje imię i nazwisko, powód i data, po której trzeba do niej wrócić. Plik jest przeznaczony do commita. |

Tabela 3. Co zostawia po sobie review

Nic więcej nie jest zapisywane i nic nie jest commitowane, jeśli nie wybierzesz trybu commitów ani nie włączysz trybu auto.

## Następne kroki

- [Uruchom review przez `/code-review:start-cr`](/pl/plugins/code-review/start-cr/).
- Argumenty i kroki bez interakcji znajdziesz w [dokumentacji referencyjnej](/pl/plugins/code-review/reference/).
