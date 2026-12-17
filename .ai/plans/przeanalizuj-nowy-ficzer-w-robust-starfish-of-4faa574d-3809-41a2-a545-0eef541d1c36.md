# Proof i code-story w zakładce Artifacts pull requesta

## Context

GitHub dodał 15.12.2026 (public preview) zakładkę **Artifacts** w PR-ze: dokumenty Markdown lub HTML pod stałą nazwą, z historią wersji. Dziś `dev-kit:pr-open` wkleja cały proof do opisu PR-a, a code-story publikuje prywatną stronę na claude.ai, którą trzeba ręcznie udostępnić. Nowa opcja, **domyślnie wyłączona**, kieruje jedno i drugie do zakładki. Przy wyłączonej opcji nic się nie zmienia.

Decyzje użytkownika:
- w opisie PR-a zostaje skrót proofu i link;
- story w zakładce **zastępuje** stronę na claude.ai;
- story dostaje wariant HTML bez JS.

## Fakty, na których stoi plan

Źródła: [changelog](https://blog.github.com/changelog/2026-12-15-pull-request-artifacts-public-preview/), [reference](https://docs.github.com/en/pull-requests/reference/pull-request-artifacts), [REST](https://docs.github.com/en/rest/pulls/artifacts), [gh-pr-artifact](https://github.com/github/gh-pr-artifact), [dyskusja](https://github.com/orgs/community/discussions/214960).

- `gh pr-artifact publish <PR> --name <n> --body-file <f> --attach <plik>…` tworzy lub aktualizuje **własny** artefakt. Poza terminalem wypisuje TSV: status, numer, nazwa, źródło, powód. Częściowy upload daje status sukcesu, niepusty powód i niezerowy kod wyjścia.
- Załączniki działają tylko w Markdownie: do 50 na polecenie, obraz do 10 MB, wideo do 100 MB. Typu artefaktu nie da się zmienić.
- Artefakt przypisany do commita znika z domyślnej listy API po kolejnym pushu. `--commit ''` publikuje wersję bez przypisania, która zostaje na liście.
- `<script>` nie działa, a sieć jest zablokowana. To zgłoszenia użytkowników, nie dokumentacja, ale trzy oficjalne przykłady HTML nie mają żadnego `<script>`.
- Podgląd włącza każdy użytkownik dla swojego konta. Limit rozmiaru HTML nie jest udokumentowany (oficjalny przykład ma ok. 1 MB).

## Rozwiązanie

### 1. Opcja w dev-kit
- [x] `plugins/dev-kit/.claude-plugin/plugin.json`: `pr_artifacts`, boolean, `default: false`, tytuł „Pull request artifacts”. Jedna opcja dla proofu i story. Skill włącza ją tylko przy wartości `true`; niezapisana opcja dociera jako dosłowny tekst `${user_config.…}` i znaczy „wyłączone”.

### 2. `plugins/dev-kit/skills/pr-open/SKILL.md`
Szczegóły trybu idą do nowego `skills/pr-open/references/pr-artifacts.md`, czytanego tylko przy włączonej opcji. SKILL.md dostaje krótkie odwołania w krokach 1, 4, 5 i 6.

- [x] **Sprawdzenie na starcie:** `gh pr-artifact --help`. Bez rozszerzenia cały przebieg idzie dzisiejszą ścieżką, a raport podaje polecenie instalacji. Skill niczego sam nie instaluje.
- [x] **Proof:**
  - Treść renderowana jak dziś w kroku 4 trafia do artefaktu `Proof` (Markdown, `--commit ''`), z dopisanym commitem, na którym proof powstał.
  - `## Proof` w opisie zawiera zdania `claim`, ostrzeżenia o nieaktualności i link `…/pull/<n>/artifacts/<numer>`.
  - Kolejność: utworzenie PR-a, publikacja, dopisanie linku przez `gh pr edit`.
  - Ponad 50 mediów: kolejne artefakty `Proof 2`, `Proof 3` zamiast komentarzy. Ponowny przebieg usuwa własne zbędne `Proof N`, a przy pustym manifeście także `Proof`.
  - Błąd publikacji: opis dostaje pełną sekcję jak dziś, a raport podaje powód. Częściowy upload jest zgłaszany, bez ślepego ponawiania.
- [x] **Code story:**
  - Subagent dostaje argument `pr-artifact`, a przy aktualizacji także `story <link>`. (Zmiana: link zamiast pliku, code-story samo pobiera poprzednią wersję z artefaktu.)
  - PR ze starym linkiem claude.ai: link idzie do subagenta jak dziś, a po publikacji zastępuje go link do artefaktu.
  - Po `CODE_STORY status=local path=…` `pr-open` publikuje plik jako `Code story` i dopisuje link.
  - Reguła „podlinkowane story zawsze aktualizuj” obejmuje też link do artefaktu.
  - Błąd publikacji: raport podaje ścieżkę pliku i powód.

### 3. Plugin code-story
- [x] `skills/code-story/SKILL.md`: argument `pr-artifact` buduje wariant statyczny, pomija publikację na claude.ai i kończy istniejącą linią `CODE_STORY url=none status=local`. Jej format się nie zmienia. `story` przyjmuje też link do artefaktu PR-a (zmiana: zamiast ścieżki pliku). Zasada „nigdy nie edytuj PR-a” zostaje: publikuje `pr-open`.
- [x] Nowy `scripts/static-page.mjs`: czysta funkcja zmieniająca gotowy `story.html` w stronę bez JS, bez importów `node:*` (wymóg runnera testów). Wywołuje ją `assemble.mjs --static`, zapisując `story-static.html`.
  - Rozdziały i języki: `input type="radio"`, `label` i CSS; pierwszy rozdział i angielski zaznaczone.
  - Wpisane przy budowaniu: spis rozdziałów, „poprzedni/następny”, etykiety z `ui.json`, zakresy linii, numery notatek.
  - Usunięte: wykonywalny skrypt i linki do Google Fonts (zostają fonty zastępcze z szablonu).
- [x] `scripts/parse-story.mjs`: usuwa to, co dodał wariant statyczny, żeby `unpack.mjs` odtworzył z niego te same rozdziały.
- [x] `scripts/check.mjs`: dla wariantu statycznego błąd przy wykonywalnym `<script>`, zasobie z sieci albo rozdziale bez przełącznika.

### 4. Testy i evale
- [x] `plugins/code-story/tests/`: strona statyczna ma każdy rozdział i język osiągalny bez JS; rozdziały po `static → parse` są identyczne z wejściem.
- [x] `plugins/dev-kit/evals/gh-stand-in.sh`: obsługa `gh pr-artifact` (`publish`, `list`, `view`; `delete` pominięte, bo żaden przypadek go nie używa).
- [x] Nowe przypadki na bazie `pr-open-proof`, z opcją podaną przez `pluginConfigs`: opcja włączona oraz włączona bez rozszerzenia (powrót do dzisiejszej ścieżki). Obecny `pr-open-proof` pilnuje zachowania przy wyłączonej opcji.

### 5. Dokumentacja
- [x] README i `CHANGELOG.md` (`[Unreleased]`) w dev-kit i code-story oraz `.claude/rules/code-story.md` (wariant statyczny w kontrakcie znaczników).
- [x] `docs/src/content/docs/plugins/dev-kit/{pr-open.mdx,reference.md}` i strona code-story, razem z wersjami w `pl/`; nowa proza przez `anti-slop`.
- [x] Opisane wymagania i skutki: instalacja rozszerzenia, włączenie Feature preview przez każdego czytelnika, brak GitHub Enterprise Server oraz to, że **w publicznym repo story jest publiczne**.

## Poza zakresem

- `walkthrough-video` uruchomiony samodzielnie nadal dodaje wideo do opisu PR-a; opcja obejmuje proof publikowany przez `pr-open`.
- Sekcja `## Risk`, etykieta `proof`, podbicie wersji i release.

## Weryfikacja

- [x] `claude plugin test` i `claude plugin validate` dla obu pluginów, `node scripts/verify-plugins.mjs`, ShellCheck dla `gh-stand-in.sh`, `pnpm -C docs build`.
- [x] Wariant statyczny w przeglądarce z wyłączonym JS: rozdziały, oba języki, jasny i ciemny motyw.
- [ ] Evale `pr-open` (nowe i `pr-open-proof`) oraz `story-from-branch`, na koncie ewaluacyjnym zgodnie z limitami. (Nie uruchomione: brak `opp` na tej maszynie, więc nie ma tokenu konta ewaluacyjnego. `story-from-branch` przeszedł w CI na PR #98. Atrapę `gh` i asercje `artifacts` sprawdzono ręcznie odegranym przebiegiem, bez modelu.)
- [ ] Próba na prawdziwym PR-ze, za zgodą użytkownika na push i instalację rozszerzenia. **Użytkownik włącza Feature preview → Pull Request Artifacts**, bo robi się to w ustawieniach konta. (Częściowo, na PR #98: publikacja, aktualizacja pod tym samym numerem, upload obrazów i usuwanie po nazwie działają; wygląd i przełączniki w zakładce czekają na obejrzenie po włączeniu podglądu.) Sprawdzamy:
  - czy obrazy i wideo się wyświetlają;
  - czy przełączniki rozdziałów i języków działają w piaskownicy GitHuba;
  - czy link z opisu otwiera artefakt;
  - czy artefakt bez commita zostaje widoczny po kolejnym pushu;
  - czy drugi przebieg aktualizuje te same artefakty.

Jeśli piaskownica zablokuje przełączniki CSS, wariant statyczny pokaże rozdziały jeden pod drugim, z językami w `<details>`.
