# skill-choice (jev-skill-suggestion): Jev 1.16 i Gemini Decision 2

## Context
Hook `prompt.submit` pluginu jev-skill-suggestion przy każdym prompcie wybiera skill do podsunięcia. Najpierw jest ranking całego katalogu (`which`) i trzy bramki uśredniane do `gate`, potem ranking shortlisty z opisem i początkiem SKILL.md oraz pytanie `fits` na kandydata. Dziś Jev idzie przez `jev-latest`, a TypeSafe zwraca na nim `jev-1.14.0` (sprawdzone 2026-12-24). Gemini idzie przez `gemini-decision-2`, wpięty 2026-12-17 bez nowych progów. Progi 0.3/0.3 są wspólne dla wszystkich backendów (`jev-skill-suggestion.ts:299-300`), a limit opóźnienia to 800 ms. Celem są `jev-1.16.0` i `gemini-decision-2`; zostanie na starym modelu nie jest wynikiem. apply_decision, pr_risk, story_signals i proof_signals są przeniesione i ich nie ruszam.

Procedura: `.claude/rules/decision-models.md`, „How to run the move”. Przed przeformułowaniem research, przed każdym przebiegiem na żywo review brzmienia przez `agent-engineer:agent-reviewer`, progi z reguły zapisanej z góry, log przypadków przeczytanych przez autora i świeży weryfikator raportowanych liczb.

## Decyzje właściciela (2026-12-24)
- **Poprzeczka:** zły skill ≤ 10% liczonych promptów dev w leave-one-out, częstość sugestii najwyżej 2 pp poniżej bazy. Baza dla Gemini v2 to Gemini v1, dla Jev 1.16 to Jev 1.14, przy własnych progach z tej samej reguły (decyzja z 2026-12-24, zamiast dzisiejszej produkcji przy 0.3/0.3). Moja propozycja do tego: dolna granica 30% sugestii i trafionych skilli nie mniej niż baza. W praktyce baza i nowy model lądują blisko tej samej częstości i porównuję je na złych i trafionych skillach.
- **Zasada etykiet** (`local/blind/PRINCIPLE.md`): potrzebny jest skill, który pasuje do prośby czytanej z samego prompta, także gdy sesja żadnego nie załadowała. Pasować może kilka skilli naraz. Ślepa próbka 20 promptów z dev zgadzała się z etykietami agenta w 12 przypadkach na 20, a we wszystkich 8 sporach właściciel zostawił swoją etykietę albo sumę obu.
- **Etykiety dev:** pozostałe 54 prompty dev etykietuje panel Astra 6.3 (Codex) i Fable 5.2 (Claude Code na koncie do ewali) według tej zasady, a spory rozstrzyga właściciel.
- **Obciążenie ślepej próbki:** opcje w arkuszu właściciela pochodziły z czołówki rankingu `gd2-current` (`draw.mjs`), więc skill, którego v2 nie umieścił w top-3, nie mógł zostać wybrany inaczej niż przez „Other”. Krok 6 to naprawia.
- **Sprawdzian:** około 40 świeżych promptów z sesji po 2026-12-17, ten sam panel i rozstrzyganie przez właściciela.
- **Backend domyślny:** `auto` wybiera najpierw ten, który wygra na sprawdzianie. Zostaje wykrywanie tokenów w modzie: bez tokenu Jev zostaje Gemini, i odwrotnie.
- **Zgoda na przebiegi na żywo:** Jev 1.14 ×3 na wszystkich 121 promptach, Jev 1.16 ×3 na dev, Gemini v2 raz na rundę na dev. Na fresh1: Jev 1.14 ×3, Jev 1.16 ×3, Gemini v1 i v2 po razie. Gemini v1 na dev bierzemy z odpowiedzi z 12-17, jeśli hashe się zgadzają, a inaczej robimy jeden nowy przebieg.

Moje założenia, do cofnięcia przez właściciela:
- (a) `jev-1.16.0` jest przypięty niezależnie od opcji `typesafeModel`, jak `measuredModels` w innych pluginach. Opcja zostaje tylko dla backendu `gateway`, albo znika.
- (b) `gateway` (`typesafe-ai/jev`, model za bramką nieznany) dostaje progi Jev 1.16 bez osobnego pomiaru.
- (c) Prompty `assistant_loaded`, przy których hook podsunął skill (20 na dev), wracają do liczenia: przy zasadzie „pasuje do prompta” etykieta panelu nie zależy już od tego, co sesja załadowała.
- (d) Starego holdoutu (47 promptów, użyty co najmniej dwa razy) nie etykietuję na nowo. Raportuję go obok jako skażony, na starych etykietach.

## Reguła progów (zapisana przed pierwszym strojeniem)
Jedna para `gateThreshold`/`fitsThreshold` na backend. Siatka co 0.01, tylko dev, a dla Jev wszystkie 3 przebiegi razem. Jednostka to liczony prompt.
1. Najpierw dopasowuję bazę (v1, 1.14) z jedną ograniczającą regułą: częstość sugestii ≥ 30%. Nowy model: odrzuć pary, przy których częstość sugestii spada poniżej max(30%, baza − 2 pp).
2. Spośród reszty minimalizuj zły skill, potem maksymalizuj trafione, potem częstość sugestii.
3. Margines: podnoś próg, który decyduje o najbliższym złym skillu, aż ten skill leży co najmniej 0.05 pod progiem, o ile krok 1 dalej przechodzi. Inaczej raportuję margines taki, jaki jest.
4. Obok raportuję wynik leave-one-out (jedna sesja to jeden prompt) i margines.

**Zły skill pod nową zasadą:** sugestia spoza etykiety nie jest z automatu zła, bo może pasować do prompta. Każdą taką sugestię, którą zrobi którekolwiek ramię, wspólną pulą dla wszystkich ramion i modeli, ocenia panel według zasady, a spory rozstrzyga właściciel. Dopiero potem liczę złe skille. Przy barze 10% na około 74 promptach dwa czy trzy takie przypadki rozstrzygają wynik.

**Opóźnienie w regule wyboru rundy:** runda, której p90 czasu zapytania (bez kolejki limitera) przekracza 800 ms albo rośnie o więcej niż 20% wobec obecnych pytań tego backendu, odpada, nawet jeśli spełnia bar.

**Wybór domyślnego backendu (fresh1, około 40 promptów):** wygrywa backend, który spełnia bar wobec swojej bazy i ma mniej złych skilli przy zamrożonych progach. Remis w złych skillach rozstrzyga więcej trafionych, a dalszy remis niższe p90 opóźnienia. Jeśli żaden nie spełnia baru, zostaje dzisiejsza kolejność (TypeSafe pierwszy), a brak raportuję wprost.

Bar sprawdzam na wyniku leave-one-out. Wybór rundy: wygrywa ta, która spełnia bar, potem ta z mniejszą liczbą złych skilli, potem z większą liczbą trafionych, potem z szerszym marginesem. Runda z brzmieniem z gd2/gd3 jest dopasowana w próbie.

## Kroki
- [x] 0. Ustalone, na co wskazuje `jev-latest`: `jev-1.14.0`. Ślepa próbka, zasada etykiet i decyzje właściciela, jak wyżej.
- [x] 1. Plan przyjęty przez właściciela (2026-12-24).
### A. Stare modele, póki odpowiadają, i baseline
- [x] 2. Runner: zapis modelu z odpowiedzi zamiast z requestu (dziś `decode` zwraca model z opcji), tokenów `usage` od TypeSafe i czasu samego zapytania, bez kolejki limitera. Odpowiedzi idą do `local/models/answers/` (`--out`). Do `paths` w `eval-data.json` trafiają `models`, `blind`, `owner` i `fresh1`. Sprawdzam też, co produkcja robi po przekroczeniu 800 ms, i tak samo oceniam takie odpowiedzi w ewaluacji. (zrobione: model z odpowiedzi, `usage`, `fetchMs`; produkcja po 800 ms na zapytanie nie podsuwa nic, cutoffs.mjs liczy to tak samo)
- [x] 2b. Metryka: etykieta jako zbiór (trafienie, gdy sugestia należy do niego), filtr okrężności wyłączony dla etykiet z `local/owner/`, etykiety czytane stamtąd, pula ocen sugestii spoza etykiety i skrypt siatki, marginesu i leave-one-out per reguła wyżej (`local/models/cutoffs.mjs`). Testy w `metrics.test.mjs`. (zrobione w `local/models/cutoffs.mjs`; metrics.mjs bez zmian, etykiety właściciela nie są okrężne z definicji)
- [x] 3. Nagranie Jev 1.14 ×3 na wszystkich 121 promptach. (121/121 ×3, 0 nieudanych)
- [x] 4. Świeży zbiór `local/fresh1/` z sesji po 2026-12-17, skryptami `local/extract/`. Losuję jeden prompt na sesję z zapisanym ziarnem, bez promptów z samym poleceniem `/skill` i bez sesji z tego repo z tej migracji. Warstwy: sesje z pluginem i bez niego, mniej więcej po połowie. Skład zamrażam od razu i od razu nagrywam na nim Jev 1.14 ×3, Gemini v1, Gemini v2 i Jev 1.16 ×3. Wyników nowych modeli nie oceniam przed zamrożeniem. (40 promptów, wszystkie z sesji z pluginem (69 z 69 interaktywnych), więc podział po połowie był niemożliwy; nagrane wszystkie modele)
- [x] 5. Baseline na dev na obecnych pytaniach: Jev 1.16 ×3, Gemini v1 ×1 i Gemini v2 ×1. Najpierw sprawdzam, czy Gemini odtwarza przebiegi z 12-17 co do bitu. (Gemini v2 odtwarza 12-17 co do bitu, gd1-current użyty ponownie)
### B. Etykiety
- [x] 6. Panel Astra 6.3 i Fable 5.2 na 20 promptach ślepej próbki, z pełnym katalogiem, żeby zmierzyć zgodność właściciel↔panel. Skill spoza trzech opcji pokazanych właścicielowi wraca do właściciela. Potem 54 pozostałe prompty dev i fresh1. Sędziowie dostają prompt, katalog z opisami i zasadę, bez etykiet agenta i odpowiedzi modeli. Spory rozstrzyga właściciel przez AskUserQuestion. Etykiety właściciela trafiają do `local/owner/`. (zgodność z właścicielem na ślepej: Fable 14/20, Astra 12/20 (skill czy żaden); właściciel rozstrzygnął tylko 23 spory)
### C. Analiza
- [x] 7. Progi z reguły per backend na nowych etykietach dev i porównanie z barem. Model, który przechodzi już tutaj, nie dostaje rund. (oba nowe modele przechodzą na dev w LOO, Gemini v2 na przebiegu z równoległością 1)
- [x] 8. Porównanie par 1.14↔1.16 i v1↔v2: zgodność rankingu, średnie `gate` i `fits` per etykieta, prompty, przy których jeden model podsuwa skill, a drugi nie. Analiza błędów tylko na rozjazdach, osobno dla shortlisty (czy potrzebny skill w ogóle trafia do top-3, to sprawa kontekstu) i dla bramki oraz `fits` (to sprawa pytań). Osobne pliki per backend. (`pairs.json`; analiza błędów Jev 1.16 wobec 1.14 w `local/models/error-analysis-jev.md`)
- [x] 9. Research przed przeformułowaniem, osobno per backend: wskazówki promptowania i release notes Jev 1.16 oraz gemini-decision-2, start od `research-*.md` z story-gate i proof-signals. (Jev: `local/models/research-jev.md`; Gemini pominięty, bo v2 przeszedł na dev bez rund)
### D. Rundy pytań i kontekstu (tylko dev, tylko dla modelu, który nie przechodzi)
- [x] 10. Do 3 rund na model, przez `variants` albo własną gałąź w `policy.ts`. Kontekst traktuję na równi z pytaniami: opisy skilli, długość fragmentu SKILL.md, wielkość shortlisty. Każda runda dostaje wpis w `RUNS.md` i review przez agent-reviewer. Autor loguje otwarte przypadki, a ja raportuję Δ na nieprzeczytanych. Autor jednego backendu nie czyta promptów ani raportów drugiego, co sprawdzam w transkrypcie. Przed rundą wypisuję wszystkie potrzebne skille poniżej progu, który runda zostawi. (Jev: rundy `jv1`–`jv3`, wybrany `jv3`; Gemini bez rund)
### E. Zamrożenie, sprawdzian, wpięcie
- [x] 11. FREEZE per backend (brzmienie, kontekst i progi) w `RUNS.md` przed sprawdzianem. (Jev 1.16 `jv3` 0.08/0.91, Gemini v2 0.63/0.76; wcześniejsze zamrożenie 0.73/0.73 i 0.78/0.74 zastąpione po rundach Jev i dopasowaniu Gemini bez timeoutów)
- [x] 12. Sprawdzian raz na fresh1: nowe modele przy zamrożonych progach wobec baz przy ich progach z reguły. Wygrany zostaje domyślnym backendem w `auto`. (oba chybiają o 1–2 jednostki: Jev 1.16 trafione 16 wobec 18, Gemini v2 sugestie 12.5% wobec progu 13%)
- [x] 13. Wpięcie: przypięte `jev-1.16.0` i `gemini-decision-2`, progi per backend, kolejność `auto` i założenia (a) i (b). README, CHANGELOG i docs pluginu. Domyślne modele w providerach i kopie `decision.ts` bez zmian.
- [x] 14. Zgodność z produkcją: hash każdego body budowanego przez `policy.ts` wobec hashy z eval, oba zapytania, oba backendy, dev i fresh1.
- [x] 15. Opóźnienie i koszt: p50 i p90 per ramię oraz tokeny Jev. Odsetek odpowiedzi powyżej 800 ms.
- [x] 16. Świeży weryfikator (agent-engineer) wszystkich raportowanych liczb.
- [x] 17. Lekcje w regule („What skill-choice added”), README zestawu i memory `gemini-decision-2-eval-outcome`. `experiment-log.md` zakładam tylko za zgodą. `pnpm eval:data push jev-skill-suggestion/skill-choice`, `/verify`, commity chirurgiczne, bez push.

## Faza 2: rundy Jev 1.16 (2026-12-24)

Po przeliczeniu (`local/models/RUNS.md`, „step 7b”: dopasowanie na samych odpowiedziach i rozstrzygnięcia właściciela dla sugestii spoza etykiety) Gemini v2 przechodzi poprzeczkę na dev (0.63/0.76, LOO 25/4/21 wobec v1 24/4/20), a Jev 1.16 chybia (0.65/0.74, LOO trafione 67 wobec 78, złe 11 wobec 2). Diagnoza: AUC `fits` spada z 0.92 do 0.81, bramki są bliskie losowości u obu wersji (0.46–0.62).

Decyzje właściciela (AskUserQuestion, 2026-12-24): rundy tylko dla Jev, sprawdzian na starym holdoutcie (47 promptów, Jev nigdy na nim nieoceniany), wpięcie obu backendów razem po rundzie Jev, kolejność `auto` też po niej.

Reguła wyboru rundy (zapisana przed rundą): ta sama reguła progów; runda zastępuje obecne pytania, jeśli na dev w LOO spełnia bar wobec Jev 1.14 (złe ≤ 10%, częstość ≥ baza − 2 pp, trafione ≥ baza) albo, gdy żadna nie spełnia, ma najwięcej trafionych przy złych ≤ 10%. Δ raportuję też na przypadkach nieprzeczytanych przez autora. Opóźnienie p90 ≤ 800 ms i nie więcej niż +20% wobec obecnych pytań.

- [x] H1. Holdout: panel Astra 6.3 + Fable 5.2 według tej samej zasady, spory i sugestie spoza etykiety rozstrzyga właściciel → `local/owner/cases.holdout.jsonl`. Jev 1.16 ×3 na holdoutcie nagrany od razu (Jev 1.14 jest już nagrany), oceniany dopiero po FREEZE. (sędziowie zgodni 35/47, 12 sporów rozstrzygnął właściciel; sugestie spoza etykiety oceniam po FREEZE, tylko dla zamrożonych ramion)
- [x] J1. Analiza błędów Jev 1.16 na dev, tylko na rozjazdach z 1.14, osobno shortlista i `fits`/bramka, w `local/models/error-analysis-jev.md`. (shortlista nie jest problemem; bramka na poziomie przypadku, AUC 0.62; 1.16 daje 0.83–0.88 w `fits` skillom pokrewnym tematem; same progi nie domykają różnicy)
- [x] J2. Research wskazówek promptowania Jev 1.16 (osobny agent, bez plików Gemini). (`local/models/research-jev.md`: kryteria opcjonalne, „nie” jako konkretny near-miss; cookbook ma czwartą bramkę `named`, której hook nie ma)
- [x] J3. Do 3 rund przez `variants.typesafe` (pytania `fits` i ewentualnie bramki), autor izolowany od plików i raportów Gemini, log otwartych przypadków, review agent-reviewer przed przebiegiem, 3 przebiegi na rundę.
- [x] J4. FREEZE Jev, sprawdzian raz na holdoutcie (1.16 przy zamrożonych progach wobec 1.14 przy jego progach), potem wpięcie obu (kroki 13–17 wyżej) i decyzja o kolejności `auto`.
