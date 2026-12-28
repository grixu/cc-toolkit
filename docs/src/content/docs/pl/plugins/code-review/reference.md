---
title: Dokumentacja referencyjna
description: Argumenty /code-review:start-cr, pliki projektu, które czyta, słownik raportu i kroki bez interakcji, które uruchamiają workflowy.
group: reference
sidebar:
  label: Referencja
  order: 4
---

## Argumenty start-cr

`/code-review:start-cr [paths...] [--base <branch>] [--spec <path>] [--pr <number>] [--stack] [--since-last | --all] [--auto | --fullAuto]`

| Argument | Co robi |
|---|---|
| `paths...` | Przegląda te pliki albo katalogi w całości zamiast diffu brancha. |
| `--base <branch>` | Mierzy zmianę względem tego brancha. Bez niego: branch upstream, `origin/main`, `origin/master`, `main`, potem `master`. Na branchu odciętym od innego otwartego brancha review [pyta](/pl/plugins/code-review/start-cr/#review-jednej-warstwy-stosu), czy zacząć od niego, czy od trunka. |
| `--spec <path>` | Dołącza soczewkę spec dla lokalnego pliku specu. Adres URL ani identyfikator zgłoszenia nie przejdą; review poprosi o lokalną ścieżkę. |
| `--pr <number>` | Przegląda head pull requesta z GitHuba względem jego bazy, przez `gh`. Nie przyjmuje ścieżek ani `--base`. |
| `--stack` | Przegląda [cały stos](/pl/plugins/code-review/start-cr/#review-całego-stosu), do którego należy branch, od trunka po szczyt. Nie przyjmuje ścieżek ani `--base`. |
| `--since-last` | Gdy branch był już oceniany, obejmuje bez pytania tylko to, co zmieniło się od tamtej pory. |
| `--all` | Obejmuje wszystko, bez pytania. |
| `--auto` | Stosuje bezpieczne poprawki bez menu i wypisuje resztę. |
| `--fullAuto` | Stosuje także poprawki strukturalne, security i correctness. Wygrywa, gdy podasz obie flagi. |

Tabela 1. Argumenty `/code-review:start-cr`

`/code-review:dismissals [id...]` wymienia [odrzucone uwagi](/pl/plugins/code-review/start-cr/#odrzucenie-uwagi), wszystkie albo podane, i pyta, które odnowić lub usunąć.

Nie ma argumentu do wyboru soczewek.
O tym, które ruszają, decydują zmiana i spec; zobacz [Jak to działa](/pl/plugins/code-review/how-it-works/#soczewki).

## Wymagania

| Wymaganie | Po co |
|---|---|
| `git` | Zmiana jest czytana z gita. |
| `python3` | Dołączony skrypt `get_changes.py` znajduje zmienione pliki i ustala bazę. |
| `node` | Opcjonalnie. Dzieli zmianę na części, mierzy, ile z niej przeczytała każda soczewka, prowadzi historię review, czyta odrzucone uwagi, rozpoznaje stos branchy i czyta wyniki skanerów z CI. Bez niego `Tally` mówi `Lines: not measured`, każde review obejmuje całość, odrzucone uwagi wracają, a bloku `Static scanners` nie ma. |
| Narzędzie `Agent` | Każda soczewka działa jako osobny subagent. Bez niego `start-cr` mówi o tym, zanim cokolwiek zrobi. |
| `gh` | Tylko dla `--pr`, do wykrycia, że bieżący branch to cudzy otwarty pull request, do znalezienia pull requestów stosu i do odczytania wyników Gitleaks, zizmor albo OSV-Scanner, gdy uruchamiają je twoje workflowy. |

Tabela 2. Czego potrzebuje review

## Pliki projektu czytane przez review

### Pliki, które tworzą uwagi

`CODING_STANDARDS.md` w katalogu głównym repozytorium i `CODING_STANDARDS.local.md` obok niego obowiązują razem.
Gdy się różnią, w danym punkcie wygrywa plik `.local`.
Trzymaj plik `.local` poza gitem; śledzony przez gita zostanie wymieniony w linii `Conventions` raportu.
Liczy się tylko para z katalogu głównego.

Jawna reguła, np. „Domain services MUST NOT import from `infra/`”, staje się uwagą `standards`, która ją cytuje.
Jej wagę ustala słowo kluczowe reguły:

| Słowo kluczowe | Waga |
|---|---|
| MUST, MUST NOT, NEVER, ALWAYS | `high` |
| SHOULD albo brak słowa | `medium` |
| MAY, prefer, consider | `nit` |

Tabela 3. Waga uwagi `standards`

Ogólnik w rodzaju „pisz czysty kod” nie tworzy niczego.
Reguły o formatowaniu, białych znakach, kolejności importów i cudzysłowach są pomijane, gdy w katalogu głównym leży konfiguracja formatera albo lintera, bo to narzędzie ich pilnuje.
Review sprawdza `.prettierrc*`, `biome.json`, `eslint.config.*`, `.eslintrc*`, `.editorconfig`, `ruff.toml` albo tabelę `[tool.ruff]` w `pyproject.toml`, `.golangci.yml`, `rustfmt.toml`, `phpcs.xml` i `.php-cs-fixer*`.

Przyjęty ADR, `CONTEXT.md` albo dokument decyzji w zmianie też tworzą uwagi: soczewka coherence zgłasza kod łamiący zapisaną w nich regułę.

### Pliki, które tylko usuwają uwagi

`CLAUDE.md` i `AGENTS.md` (w katalogu głównym i w każdym katalogu aż do ocenianego pliku), `CONTRIBUTING.md`, `.cursor/rules` i `.claude/rules/*.md`.
Gdy któryś opisuje styl, review przestaje go zgłaszać.
Gdy dwa pliki projektu sobie przeczą, wygrywa bardziej szczegółowy, a raport wymienia konflikt w linii `Conventions`.
Jeden wyjątek: zdanie z `CLAUDE.md` albo `AGENTS.md` o tym, jak działa kod obok niego (np. „fails open”), które zmiana łamie, trafia do scalania jako kandydat, nigdy samo jako oceniona uwaga.

Jawna reguła o zakresie testów w którymkolwiek z tych plików, np. „no unit specs for components”, to jedyna konwencja, która tworzy uwagi.
Review cytuje ją w całości i tylko soczewka tests może na jej podstawie zgłosić `unwarranted-test`, gdy według tej reguły projekt takich testów nie pisze.
Dla każdej innej soczewki taka reguła tylko usuwa uwagi.

## Słownik raportu

| Kształt | Przykład |
|---|---|
| Uwaga do kodu: `` `family` · rule · severity · lines — problem → fix `` | `` `readability` · magic-literal · medium · L22 `` |
| Werdykt o komentarzu: `` `comments` · R1–R14 · verdict · line — problem → fix `` | `` `comments` · R2 · ADD · L44 `` |

Tabela 4. Dwa kształty uwag

- **Rodziny:** `readability`, `tests`, `naming`, `module`, `objects`, `patterns`, `simplicity`, `correctness`, `regressions`, `security`, `coherence`, `assumptions`, `performance`, `spec` i definiowana przez repozytorium `standards`.
- **Wagi:** `high`, `medium`, `nit`. Uwaga z rodziny `security`, `correctness`, `regressions`, `spec`, `coherence` albo `assumptions` ma tylko `high` albo `medium`. Merge oczyszcza uwagę z `correctness`, `regressions`, `security`, `coherence` albo `assumptions` tylko na podstawie zacytowanej linii, która ją obala, albo twojego odrzucenia (poza `security`); nierozstrzygnięta zostaje jako punkt tylko do raportu, zakończony `(unconfirmed — …)`.
- **Werdykty o komentarzach:** `KEEP` (komentarz zostaje), `REMOVE`, `REWRITE` (z dokładnym tekstem), `MOVE` (tam, gdzie żyje opisywane zachowanie, albo do nowego ADR, gdy komentarz zapisuje decyzję obowiązującą inny kod) i `ADD` (brakujący komentarz wyjaśniający decyzję).
- **`(verify)`:** fakt, którego scanner nie może potwierdzić z tego, co czyta, np. zachowanie w czasie działania albo plik spoza review. Scannery czytają kod; soczewki correctness, regressions, security, performance i spec nigdy go nie uruchamiają.
- **Bloki raportu:** `Conventions`, `Headline`, sekcja na każdy plik, `Not flagged`, `Boy-scout`, `Static scanners`, gdy twoje CI uruchamia któryś ze skanerów, `Tally`, a nad nimi linia `Reconciliation`.

## Kroki bez interakcji

Trzy skille dzielą `start-cr` na kroki dla workflowów, które nie mogą odpowiadać na pytania ani uruchamiać własnych subagentów.
Są ukryte w menu `/` i nie są do ręcznego uruchamiania.
`/fd3:implement` używa ich do review każdego brancha, który buduje: `cr-prepare` raz, `cr-scan` raz na każdą aktywną soczewkę, potem `cr-merge`.
`start-cr` też używa `cr-scan`, przez agenta `scanner`.

| Skill | Argumenty | Zapisuje |
|---|---|---|
| `code-review:cr-prepare` | `--base <ref> --out <dir> [-C <checkout>] [--spec <path> [--spec-focus <codes>]] [--since-last]` | `scope.json`, `conventions.md`, `standards.md`, `parts/`, `parts.json` |
| `code-review:cr-scan` | `--lens <lens>[,<lens>…] --context <dir>` | `<lens>.md` na każdą soczewkę |
| `code-review:cr-merge` | `--context <dir>` | `cr-report.md` |

Tabela 5. Kroki bez interakcji

- **Zakres:** tylko zmiany zacommitowane, względem `--base`. Niezacommitowana praca należy do tego, kto ma checkout otwarty.
- **O nic nie pytają, niczego nie edytują.** Każdy skill pisze tylko do katalogu kontekstu i zwraca blok zamykający ze statusem.
- **Nazwy soczewek** to nazwy plików reguł bez rozszerzenia: `comments`, `readability`, `naming-module`, `objects-patterns`, `simplicity-types`, `tests`, `correctness`, `regressions`, `security`, `coherence`, `assumptions`, `performance`, `spec`, `hookify`.
- **`--spec-focus "DB-1,D3"`** wskazuje kodami elementów albo identyfikatorami decyzji część specu, którą implementuje zmiana. Wymaga `--spec`. Soczewki spec i correctness oceniają zmianę najpierw względem tych elementów.
- **`--since-last`** ogranicza review do plików zmienionych od ostatniego review brancha i zapisuje historię dla następnego. Bez tej flagi skille nie czytają ani nie zapisują historii. `/fd3:implement` jej nie podaje.
- **Lista soczewek** (`--lens comments,security`) uruchamia soczewki jedna po drugiej w jednym agencie. Początkowe czytanie płaci się raz, ale późniejsze soczewki czytają z wcześniejszymi w kontekście, a ich zgodność nie liczy się jako zbieżność. Przy dużej zmianie coherence, assumptions, tests i regressions działają jako osobne agenty. `/fd3:implement` używa jednego agenta na wszystkie soczewki, gdy zmiana ma najwyżej trzy oceniane pliki i najwyżej dwie części.

| Skill | Statusy |
|---|---|
| `cr-prepare` | `ready`, `empty` (z alternatywną bazą, gdy skrypt ją znalazł), `error` |
| `cr-scan` | `scanned`, `inactive`, `error`, jeden blok na każdą soczewkę z listy |
| `cr-merge` | `merged`, `incomplete` (wymienia soczewki, które się nie zgłosiły), `error` |

Tabela 6. Statusy zamykające

Pusta zmiana albo soczewka, która się nie zgłosiła, wraca jako status, nigdy jako czyste review.
`cr-merge` zwraca jedną linię na uwagę z klasą poprawki `safe`, `structural` albo `report-only`, listę `unowned` z prawdziwymi problemami, których nie nazywa żadna reguła, i linię `security-review` z plikami zostawionymi dla `/security-review` z Claude Code.

## Zapisywane pliki

| Plik | Kto zapisuje | Gdzie |
|---|---|---|
| `scope.json`, `conventions.md`, `standards.md`, `parts/`, `parts.json` | `start-cr` albo `cr-prepare` | katalog kontekstu |
| `digests.json` oraz `earlier.json` z otwartymi uwagami ostatniego review | `start-cr` albo `cr-prepare --since-last` | katalog kontekstu |
| `<lens>.md` | każdy scanner, przez `cr-scan` | katalog kontekstu |
| `cr-report.md` | `start-cr` albo `cr-merge` | katalog kontekstu |
| twój wybór, pod raportem w `cr-report.md` | `start-cr`, przed stosowaniem poprawek | katalog kontekstu |
| `<repo>-<hash>/<branch>.json`, historia review | `start-cr` albo `cr-merge` po `cr-prepare --since-last` | `$CODE_REVIEW_STATE_DIR`, a bez niej `code-review/` w `$XDG_CACHE_HOME` albo `~/.cache` |
| `dismiss.json` z uwagami, które właśnie odrzucasz | `start-cr`, po twojej odpowiedzi | katalog kontekstu |
| `dismissed.json` z odrzuconymi uwagami, które dotyczą tego review | `start-cr` albo `cr-merge`, gdy każda soczewka dostarczyła wynik | katalog kontekstu |
| `ci-scanners.json` z tym, co skanery z CI znalazły dla tego commita, bez komunikatów i fragmentów kodu | `start-cr` albo `cr-merge`, gdy każda soczewka dostarczyła wynik | katalog kontekstu |
| `<plik>-<reguła>.md`, jedna [odrzucona uwaga](/pl/plugins/code-review/start-cr/#odrzucenie-uwagi) | `start-cr`, gdy podasz powód zostawienia uwagi | `.ai/code-review/dismissed/` albo `dismissals_dir` w repozytorium |
| plik szkicu review | `start-cr` w trybie reviewera | katalog roboczy sesji |
| `<repo>.worktrees/cr-pr-<number>` | `start-cr --pr`, gdy checkout nie stoi na headzie | obok repozytorium |
| `<repo>.worktrees/cr-stack-<commit>` | `start-cr --stack`, gdy checkout nie stoi na szczycie stosu albo ma niezacommitowane zmiany | obok repozytorium |

Tabela 7. Pliki zapisywane przez review

## Opcje pluginu

Opcje otworzysz przez `/plugin configure code-review@cc-toolkit`.
Narzędzia `change_types` i `apply_decision` rejestrują się na starcie sesji, więc zmiana działa od następnej sesji.

| Opcja | Domyślnie | Co robi |
|---|---|---|
| `auto_apply` | `off` | Które poprawki `start-cr` [stosuje bez menu](/pl/plugins/code-review/start-cr/#poprawki-bez-menu): `off` pyta, `standard` działa jak `--auto`, `full` jak `--fullAuto`. |
| `commit_mode` | `ask` | Jak commitować zastosowane poprawki, z trybem auto i bez niego: `family` (jeden commit na rodzinę uwag), `fixup`, `one` albo `none`, czyli bez commita. `ask` pyta w menu, a w przebiegu auto oznacza `family`. `fixup` zmienia się w `family` na branchu bez własnych commitów. |
| `dismissals_dir` | `.ai/code-review/dismissed` | Gdzie trzymać odrzucone uwagi, jako ścieżka wewnątrz repozytorium. Gdy ścieżka wychodzi poza nie, obowiązuje domyślna. |
| `decision_backend` | `off` | Model, który [nadaje typy zmienionym plikom źródłowym](/pl/plugins/code-review/how-it-works/#jak-typy-zmian-je-zawężają), żeby soczewki pomijały to, czego ich reguły nie ocenią, i odpowiada na [pytania o poprawki strukturalne](/pl/plugins/code-review/start-cr/#model-odpowiada-na-pytania-o-poprawki). `off` uruchamia każdą soczewkę na każdym pliku, pyta o każdą poprawkę i niczego nie wysyła. `typesafe` używa TypeSafe Jev, `gemini` używa Gemini Decision. `auto` używa Jev, gdy ustawiony jest `TYPESAFE_API_KEY`, a w przeciwnym razie Gemini, bo Jev wypadł lepiej w ewaluacjach obu decyzji. |
| `typesafe_endpoint` | `https://api.typesafe.ai` | Bazowy URL API TypeSafe. |
| `collegium_run` | `ask` | Dodaje obok soczewek recenzję OpenAI Codex przez plugin [collegium](https://github.com/grixu/cc-toolkit/tree/main/plugins/collegium): `always`, `never` albo `ask` raz na review. Wysyła zmianę do OpenAI. |
| `omp_run` | `ask` | Dodaje w ten sam sposób, niezależnie, recenzję przez omp. Wysyła zmianę do dostawców, których config Collegium przypisał do omp, np. MiniMax, Z.ai albo OpenAI. |

Tabela 8. Opcje pluginu

Backend bez klucza działa jak `off`.

Klucze API pochodzą tylko ze zmiennych środowiskowych: `TYPESAFE_API_KEY` oraz `GEMINI_DECISIONS_API_KEY` albo `GEMINI_API_KEY`. Wyeksportuj je przed uruchomieniem `claude`, na przykład w profilu powłoki.
Klucz Gemini musi mieć dostęp do `gemini-decision-2`.

## Ograniczenia

- **To nie jest audyt bezpieczeństwa.** Soczewka security nie skanuje zależności, plików `.env`, lockfile'i ani przypięcia wersji akcji. Do tego uruchom `/security-review` z Claude Code. Jeśli twoje CI uruchamia któryś ze skanerów, raport [podaje jego wyniki](/pl/plugins/code-review/how-it-works/#co-wykryły-skanery-z-twojego-ci).
- **Reguły są pisane głównie pod JavaScript i TypeScript** oraz kod imperatywny i obiektowy. Reguła bez odpowiednika w danym języku zostaje odpuszczona, a nie naciągnięta.
- **Soczewka assumptions czyta zainstalowane zależności.** W checkoucie bez nich korzysta z instalacji w głównym worktree, gdy lockfile przypina tę samą wersję. W przeciwnym razie sięga po typy, README albo changelog samej paczki, a gdy żadne z nich nie rozstrzyga sprawy, oznacza twierdzenie jako `(verify)`.
