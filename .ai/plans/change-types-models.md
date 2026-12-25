# change_types (code-review): Jev 1.16 i Gemini Decision 2

## Context
Narzędzie MCP `change_types` pluginu code-review zadaje siedem pytań binarnych na plik źródłowy (`hooks/change-types.ts`). `typesOf` zamienia odpowiedzi na typy, a `cr-prepare` zabiera soczewkom pliki typów zawężających (`tooling`, `migration`, `presentation-only`). `classifyChange` w `hooks/register.ts` woła `createProvider` bez przypiętego modelu, więc Jev idzie przez `typesafe_model` albo domyślny `jev-1.14.0`, a Gemini przez domyślny `gemini-decision-1`. `CONFIDENT` wynosi 0.8 dla obu backendów i jest jeden na wszystkie pytania. Celem są `jev-1.16.0` i `gemini-decision-2`; zostanie na starym modelu nie jest wynikiem.

Koszt błędu jest asymetryczny: błędne wykluczenie traci znalezisko, a pominięte zawężenie kosztuje tylko trochę tokenów.

Procedura: `.claude/rules/decision-models.md`, „How to run the move”. Przed przeformułowaniem robię research, przed każdym przebiegiem na żywo brzmienie przegląda `agent-engineer:agent-reviewer`, progi wybiera reguła zapisana z góry, autor loguje przeczytane przypadki, a raportowane liczby sprawdza świeży weryfikator.

## Decyzje właściciela (2026-12-24)
- **Poprzeczka**, per backend wobec starego modelu tego samego backendu:
  - 0 błędnych wykluczeń na zestawie syntetycznym i na replayu;
  - margines ≥ 0.05 do najbliższego negatywu na każdym pytaniu, które decyduje o regule strażnika;
  - liczba zabranych par soczewka–plik na replayu nie mniejsza niż u starego modelu przy **jego progu z tej samej reguły** (równy margines, jak w regule decyzji). To nie są dosłowne 107 i 59 z 2026-12-02: tamte liczby zmierzono przy 0.8, a Gemini v1 ma przy 0.8 margines 0.01 na `tooling` (najbliższy negatyw 0.79), więc reguła da mu wyższy próg i mniej par. Obie liczby raportuję obok siebie.

  Górna granica przy 0 z 34 znalezisk (około 8.5%, jednostronnie 95%) jest zaakceptowana.
- **Sprawdzian:** mały replay samego modelu decyzyjnego na kontekście sesji /start-cr nagranych po 2026-12-02. Bez nowych etykiet i bez pełnych sesji A/B.
- **`typesafe_model`:** usuwam ją z `plugin.json`, README i docs. Modele są przypięte w kodzie.
- **Tryb backendu:** gdy oba klucze są ustawione, wybór zostaje przy użytkowniku (`chooseBackends` bez zmian, bez fallbacku).
- **Poprzeczka, zmiana (2026-12-24, po baseline):** liczbę par zastępuje precyzja. Nowy model przy swoim progu z reguły musi mieć poprawnych par soczewka–plik co najmniej tyle, co stary przy swoim progu z reguły, a błędnych najwyżej tyle. Dalej obowiązuje 0 błędnych wykluczeń i margines ≥ 0.05. Pary waży się liczbą soczewek, które plik traci (tooling i migration 1, presentation-only 4). Etykiety pochodzą ze ślepego panelu (Fable i Opus, `local/models/labels/`). Plik z typem, którego panel jeszcze nie ocenił, dostaje ślepą etykietę przed oceną rundy. Po etykietach partii 2 cel na dev to Gemini v2 ≥ 71 poprawnych i ≤ 107 błędnych (dziś 69/49 przy 0.77), a Jev 1.16 ≥ 65.33 i ≤ 39 (dziś 60.67/1.33 przy 0.88).
- **Przebiegi na żywo:** zgoda na Jev 1.14 i 1.16 po 3 przebiegi na zestawie syntetycznym i replayu oraz na Gemini v2 po jednym przebiegu na rundę.

## Zbiory
- **dev:** zestaw syntetyczny (`cases.mjs`, 30 plików, 14 zawężeń) i replay z 2026-12-02 (19 sesji, 34 znaleziska w soczewkach, które macierz zawęża). Zestaw syntetyczny był używany wielokrotnie, a replay raz, na starych modelach.
- **sprawdzian:** sesje /start-cr nagrane po 2026-12-02 (start od `evals/apply-decision/local/holdout/sessions.txt`), puszczone przez `replay.mjs`. Etykiety to znaleziska tych przeglądów w soczewkach zawężanych przez macierz. Skład zamrażam przed pierwszym przebiegiem nowego modelu i używam go raz.
- **Cenzurowanie:** w sesjach po 2026-12-02 `change_types` działał na żywo (np. holdout apply-decision woła `mcp__code-review__change_types`). Pliki, które wtedy zabrał soczewce, nie mogły dać w niej znaleziska, więc ich „0 błędnych wykluczeń” jest częściowo nieobserwowane. Dla każdej sesji ustalam, czy narzędzie działało, z jakim backendem i co zabrało. Pary soczewka–plik zabrane na żywo liczę osobno i nie wliczam ich do błędnych wykluczeń. Liczyć można tylko znaleziska w parach, których narzędzie wtedy nie zabrało. To samo sprawdzam w replayu z 2026-12-02.
- **Kontekst replayu:** nagrania sesji (`runs/*.json`) nie trzymają `diff`, `head` ani `changed_files` per plik. `replay.mjs` odtwarza je z gita (`git show` na commitach sesji), więc klony repozytoriów są potrzebne. To odstępstwo od „reużyj kontekstu”: kontekst jest ten sam, tylko odtwarzany z repozytorium.

## Reguła progu (zapisana przed pierwszym strojeniem)
Jeden `CONFIDENT` na backend, siatka 0.60–0.95 co 0.01, tylko dev, a dla Jev wszystkie 3 przebiegi razem.
1. Odrzuć progi, przy których którykolwiek przypadek dev (syntetyczny negatyw albo plik ze znaleziskiem w replayu) zostaje błędnie wykluczony w którymkolwiek przebiegu.
2. Margines: negatyw to para plik–typ zawężający, która zabrałaby plik soczewce, gdzie jest znalezisko (w replayu tylko typ, który zabiera plik tej właśnie soczewce), albo para z syntetycznego negatywu. Typ wymaga wszystkich swoich warunków. Brak na warunku „tak” to `próg − p`, a na warunku „pewne nie” `p − (1 − próg)`. Margines negatywu to największy brak spośród jego warunków. Odrzuć progi, przy których najmniejszy margines jest poniżej 0.05.
3. Spośród reszty wybierz najniższy próg, czyli ten, który zabiera najwięcej par soczewka–plik na replayu.
4. Jeśli nic nie zostaje, runda jest chybiona i idzie następna. Progu per pytanie nie dodaję, chyba że analiza pokaże, że jedno pytanie samo blokuje siatkę.

Obok raportuję: leave-one-session-out na replayu (próg dopasowany bez sesji, liczone błędne wykluczenia w niej), liczbę zawężeń z 14 na zestawie syntetycznym oraz ile par przesuwa krok 0.01 wokół progu.

Reguła wyboru rundy (zmieniona 2026-12-24 razem z poprzeczką): wygrywa runda, która spełnia poprzeczkę, potem ta z większą liczbą poprawnych par, potem ta z mniejszą liczbą błędnych, potem ta z szerszym marginesem.

Liczenie par precyzji (`local/models/precision.mjs`): każdy przebieg liczy swoje pary, a ramię Jev podaje średnią z 3 przebiegów, tak jak zabrane pary w `cutoffs.mjs`. Typ pliku, który zabiera ramię bazowe albo oceniane, a który nie ma etykiety, dostaje ślepą etykietę od tego samego panelu (Fable i Opus, te same instrukcje) przed oceną rundy. Para z rozbieżną albo niepewną etykietą nie liczy się ani jako poprawna, ani jako błędna. 40 typów plików zabieranych przez wszystkie ramiona bazowe idzie do panelu teraz (partia 2), bo runda, która porzuci któryś z nich, inaczej by tego nie pokazała. Rundę z brzmieniem przeniesionym z gd2/gd3 (wybranym na odpowiedziach dev) raportuję jako dopasowaną w próbie.

## Kroki
- [x] 0. Odpowiedzi właściciela na pięć pytań z handoffu, jak wyżej.
- [x] 1. Plan przyjęty przez właściciela (2026-12-24), z założeniami (a)–(d) i zgodą na przebieg Gemini v1.

### A. Narzędzia i stare modele, póki odpowiadają
- [x] 2. `run.mjs`: hash body każdego zapytania, model odczytany z odpowiedzi (nie z opcji), czas samego zapytania, odpowiedzi zapisywane w `local/models/answers/` (`--out`). `models` trafia do `paths` w `eval-data.json`. (zrobione: `capture.mjs`, warianty przez `CHANGE_VARIANTS`; `paths` dopiszę przy push)
- [x] 3. `replay.mjs`: `--backend`, `--model` i `--prompts`, hash body, wyjście do `local/models/`. Dalej woła produkcyjne `classifyChange`. Wariant pytań trafia do niego przez opcję eksportowaną z `change-types.ts` (pytania per backend wpisywane w `DecisionRequest.variants`), a model przez ten sam parametr, którym wpięcie przypnie model w kroku 13. Dzięki temu replay mierzy kod, który pójdzie do produkcji.
- [x] 4. Odtworzenie replayu: `pnpm eval:data pull code-review/apply-decision` i `code-review/change-types`, klony repozytoriów w `local/replay/clones/` (poza `paths`), lista sesji z odtwarzalnymi commitami. Dla każdej sesji ustalam, czy `change_types` działał na żywo i co zabrał (cenzurowanie). Sprawdzam, czy odpowiedzi Gemini v1 z 2026-12-02 odtwarzają się co do bitu przy tych samych body; gdzie tak, używam ich zamiast nowego przebiegu v1. (repozytoria czytane na miejscu, bez klonów; dev 24/24 sesji, w tym bizwave; Gemini v1 i v2 odtwarzają 12-17 co do bitu; cenzurowanie per para z wyniku narzędzia w transkrypcie, `local/replay/live.mjs`)
- [x] 5. Zbiór sprawdzianu: (36 sesji z holdoutu, 3 pominięte, bo wynik narzędzia na żywo jest nieczytelny; 96 nieocenzurowanych znalezisk na plikach źródłowych, górna granica przy 0 błędów ≈ 3.1%; wszystkie 8 replayów bazowych kompletne, 2807/2807 odpowiedzi 200) sesje po 2026-12-02 z odtwarzalnymi commitami, skład zamrożony w `local/check/sessions.txt`. Przy zamrożeniu podaję liczbę nieocenzurowanych znalezisk w zawężanych soczewkach i wynikającą z niej górną granicę przy 0 błędów. Jeśli to garstka, sprawdzian niczego nie certyfikuje, a Ty decydujesz, czy go puszczać. Od razu nagrywam na nim Jev 1.14 ×3 (i Gemini v1, jeśli zgodzisz się na założenie (d)), a nowe modele też od razu, ale bez oceniania przed FREEZE.
- [x] 6. Baseline na dev na obecnych pytaniach: Jev 1.14 ×3 i 1.16 ×3, Gemini v2 raz, a Gemini v1 z odpowiedzi z 2026-12-02 i 12-17 (nowy przebieg tylko za zgodą, założenie (d)). Na zestawie syntetycznym i replayu.

### B. Analiza
- [x] 7. Próg z reguły per backend dla każdego modelu i porównanie z poprzeczką. Model, który przechodzi już tutaj, nie dostaje rund. (`local/models/baseline.md`: oba nowe modele chybiają poprzeczki w liczbie par; ślepy panel pokazał, że nadwyżka starych to głównie błędne wykluczenia; poprzeczka wraca do właściciela; właściciel przyjął poprzeczkę precyzji, wobec której oba nowe modele chybiają tylko liczbą poprawnych par: v2 18 < 20, Jev 1.16 10 < 14)
- [x] 8. Porównanie par 1.14↔1.16 i v1↔v2 na tych samych plikach: marginesy per pytanie i reguła strażnika, histogram p, pliki, na których typy się rozjeżdżają, i ile par soczewka–plik każdy model zabiera. Analiza błędów tylko na rozjazdach, w osobnych plikach per backend. Gemini zaczyna od `local/gd3/error-analysis.md` (`tooling` dla konfiguracji frameworka).
- [x] 9. Research wskazówek promptowania per backend, tylko dla modelu, który nie przechodzi: `research-*.md` z pr_risk, story-gate, proof-signals i skill-choice plus dokumentacja.

### C. Rundy pytań i kontekstu (tylko dev, tylko model, który nie przechodzi)
- [x] 10. (Gemini: gd3, gd4, gd5 z przeglądem, gd5 spełnia poprzeczkę; Jev: jv1 z przeglądem spełnia ją w pierwszej rundzie, 68/12.67 wobec 65.33/39) Do 3 rund na model przez `DecisionRequest.variants`. Kontekst traktuję na równi z pytaniami (np. `head` dłuższy niż 60 linii, importy pliku). Każda runda dostaje wpis w `RUNS.md` i review przez agent-reviewer przed przebiegiem. Autor loguje otwarte przypadki, a ja raportuję Δ na nieprzeczytanych. Autor jednego backendu nie widzi plików ani raportów drugiego, co sprawdzam w transkrypcie. Przed rundą wypisuję każdy negatyw z marginesem poniżej 0.10 na którymkolwiek pytaniu, nie tylko ten, w który runda celuje.

### D. Zamrożenie, sprawdzian, wpięcie
- [x] 11. (Gemini: gd5, 0.60; Jev: jv1, 0.60; RUNS.md) FREEZE per backend (brzmienie, kontekst, `CONFIDENT`) w `RUNS.md` przed oceną sprawdzianu.
- [x] 12. (0 błędnych wykluczeń we wszystkich ramionach na 96 nieocenzurowanych znaleziskach; margines v2 0.59, Jev 1.16 0.58; zabrane pary: v1 2823 → v2 456, Jev 1.14 1318.7 → 1.16 325.7, bez etykiet precyzji) Jeden sprawdzian: nowe modele przy zamrożonym progu wobec starych przy ich progu z reguły. Raportuję błędne wykluczenia, zabrane pary, marginesy i górną granicę. Sprawdzian certyfikuje tylko 0 błędnych wykluczeń na nieocenzurowanych znaleziskach i margines; precyzję mierzę na dev, bo sprawdzian jest bez nowych etykiet (decyzja właściciela). Replaye `check-*-current` nowych modeli powtarzam na zamrożonym brzmieniu, a starych nie otwieram.
- [x] 13. (`CHANGE_MODELS` w `change-types.ts`, przekazane w `classifyChange`; `CONFIDENT` 0.6/0.6; warianty gd5 i jv1 w `CHANGE_VARIANTS`; `typesafe_model` usunięty z `plugin.json`, docs EN/PL i CHANGELOG, README pluginu go nie wymieniał) Wpięcie w `register.ts`: przypięte `jev-1.16.0` i `gemini-decision-2` dla `change_types` (na wzór `measuredModels`), `CONFIDENT` per backend, ewentualny wariant pytań. Usunięcie `typesafe_model` z `plugin.json`, README, docs i CHANGELOG. Domyślne modele w `providers/*` i kopie `decision.ts` zostają bez zmian.
- [x] 14. (dev 601/601, sprawdzian 2807/2807, oba backendy) Zgodność z produkcją: hash każdego body z `classifyChange` wobec hashy z `run.mjs` i `replay.mjs`, oba backendy, dev i sprawdzian.
- [x] 15. (35/35, `verify-plugins` i `claude plugin validate` przechodzą) Testy modu (`claude plugin test`) dla przypiętych modeli i progów.
- [x] 16. (7 z 8 potwierdzonych; poprawione 68/36 → 68/40; równoważność odtworzona w `local/models/equivalence.mjs`; CHANGELOG złagodzony: in-sample, etykiety LLM, sprawdzian tylko błędne wykluczenia) Świeży weryfikator (agent-engineer) wszystkich raportowanych liczb.
- [x] 17. (reguła, README zestawu, experiment-log, memory, push R2 z `models` i `gd3` w `paths`; `/verify` i commity poniżej) Lekcje: reguła („What change-types added”, tylko nowe i ogólne), README zestawu, `agent-engineering/experiment-log.md`, memory `gemini-decision-2-eval-outcome`. `pnpm eval:data push code-review/change-types`, `/verify`, commity chirurgiczne na `feat/gemini2` (PR #99), bez push.

## Założenia do cofnięcia przez właściciela
- (a) `apply_decision` zostaje przy swoich `APPLY_MODELS` i `THRESHOLDS`. Ruszam tylko `change_types`.
- (b) Macierz w `references/review-setup.md` zostaje bez zmian. Wynik mierzę przy niej.
- (d) Gemini v1 jako linia bazowa: tam, gdzie hashe body się zgadzają, biorę jego odpowiedzi z 2026-12-02 i 12-17. Tam, gdzie się nie zgadzają, i na zbiorze sprawdzianu potrzebny jest jeden nowy przebieg v1, o który wprost nie pytałem.
- (c) Gdy oba klucze są ustawione, `cr-prepare` dziś niczego nie zawęża, dopóki użytkownik nie wybierze backendu. Sprawdzam, czy po wyborze woła narzędzie ponownie. Jeśli nie, zgłaszam to jako osobną sprawę i tego nie zmieniam.
