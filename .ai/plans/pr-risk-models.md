# pr_risk: Jev 1.16 i Gemini Decision 2

## Context
pr_risk ustala poziom ryzyka scorerem czynników (`hooks/factors.ts`), strojonym na Jev 1.14. TypeSafe zapowiada w ciągu miesiąca notę o deprecjacji 1.13 i 1.14 ([Jev 1.16, 2026-12-16](https://typesafe.ai/blog/jev-1-16)). Jej przypis 4 wprost wyłącza z obietnicy poprawy „highly tuned thresholds for old models”. Cel: Jev 1.14 → 1.16 i Gemini v1 → v2 w pr_risk. story_signals zostaje na swoich modelach do osobnej sesji.

**Nowa miara (decyzja właściciela z 2026-12-19, zastępuje koszt z 2026-11-07):** trafność oceny, czyli dokładna zgodność poziomu z oceną referencyjną najlepszego modelu LLM (Fable, Astra). Koszt (b), over/under i dangerous misses raportujemy obok jako miary drugorzędne.

**Poprzeczki:** nowy model nie może zejść poniżej bazy, a celem jest co najmniej +5 pp. Bazą dla Jev 1.16 jest Jev 1.14, a dla Gemini v2 Gemini v1. Na starych etykietach V5 (b) baza wynosi dziś: Jev 64.8%, Gemini v1 68.4%. Na etykietach nowego sędziego trzeba ją policzyć od nowa (krok 4). Uwaga: panel osiąga wobec właściciela tylko 72.9% zgodności dokładnej, więc +5 pp nad Gemini v1 to okolice sufitu etykiet.

**Zakres:** mierzymy tylko zapytania czynnikowe. Diff, intents i policy idą nowym modelem bez oceny jakości (decyzja właściciela). Poziom zależy od nich tylko przez policy → `testGap` → kredyt za dowody, przez fallback przy awarii czynników i przez próg slice'a bez odpowiedzi. Krok 2 ogranicza ten wpływ z obu stron.

**Dane:** V5 (707 stanów) to dev. V8 jest wydany i nie służy już do decyzji. Sprawdzian końcowy to V9 ze świeżych PR (decyzja właściciela).

## Pytania otwarte (przed krokiem 3): wszystkie cztery propozycje przyjęte 2026-12-19
- [x] Q1. **Skąd są istniejące oceny ryzyka w świeżych PR?** Jeśli to wynik samego pr_risk (Jev 1.14 albo Gemini v1), nie mogą służyć za etykiety ani trafić do sędziego, bo baza wygrałaby z definicji. Propozycja: używać ich tylko do stratyfikacji losowania, a sekcję ryzyka wycinać z opisu, który widzą sędzia i narzędzie.
- [x] Q2. **Czy V5 dostaje etykiety od tego samego sędziego?** Propozycja: tak. Inaczej dev i sprawdzian mierzyłyby względem różnych referencji, a słowo „baza” znaczyłoby dwie różne rzeczy.
- [x] Q3. **Bariera bezpieczeństwa.** Trafność dokładna jest symetryczna. Według niej Gemini v1 już wygrywa z Jev 1.14 (68.4 wobec 64.8), choć ma 19 dangerous misses wobec 12. Propozycja: dangerous misses nie wyżej niż u bazy, jako warunek konieczny.
- [x] Q4. **Sędzia.** Propozycja:
  - dwie różne rodziny modeli niezależnie: Fable 5.2 (`claude -p` na tokenach ewaluacyjnych) i gpt-6.3-astra (Collegium);
  - rozbieżności rozstrzyga trzeci model;
  - wejście to diff, opis PR i definicje osi z policy-v5;
  - dla PR już zmergowanych także historia po merge'u (reverty, poprawki tych samych plików). To najbliższe „stanowi rzeczywistemu”.

## Kroki
### A. Miara i sędzia (offline poza krokiem 3)
- [x] 0. Plan w `.ai/plans/pr-risk-models.md`.
- [x] 1. `fe-eval.mjs` i `metrics.mjs` (tylko ewaluacja):
  - trafność dokładna w widoku (b), ważona jak koszt;
  - sparowany bootstrap Δ w pp, klastrowany po repo;
  - stała `medium` jako punkt odniesienia, żeby pokazać, że miara nie jest zdegenerowana;
  - wykrywalna różnica na V5 z zapisanych ramion (Jev 1.14 z nagrań, Gemini v1/v2). Na tej podstawie wybieram rozmiar V9 tak, żeby +5 pp było wykrywalne.
  Wynik: `--live` zapisuje teraz odpowiedzi do `local/answers/`, a `--answers <plik> [--base <plik>]` liczy je offline. Przebiegi z 2026-12-17 zapisały tylko agregaty, więc powtórzyłem Gemini v1 i v2 na V5. Liczby wyszły identyczne. Wykrywalna różnica w trafności (80% mocy, 15 repo) na V5 (b) to ±7.8 pp dla v1 wobec Jev 1.14 i ±12.2 pp dla v2 wobec v1, a w widoku (a) od ±5.9 do ±8.5 pp. Stała `medium` osiąga 24% (b), więc miara nie jest zdegenerowana. Wniosek: +5 pp na V5 jest niewykrywalne. Żeby było wykrywalne na V9, potrzeba około 4× więcej etykiet niż w widoku (b) na V5 (około 500 PR) i więcej niż 15 repo.
- [x] 2. Granica wpływu policy: replay V5 z pustym `testsNotRequired` i ze wszystkimi slice'ami zdjętymi. Liczba zmian poziomu i Δ trafności. Wynik: 0 z 506 przypadków-rund zmienia poziom, dla Jev 1.14, Gemini v1 i v2. Zdjęcie wszystkich slice'ów usuwa 430 z 1266 luk testowych i podnosi kredyt z 6 do 14 grup, ale grupa z kredytem nigdy nie ustala maksimum. Slice'y przychodzą z wejścia narzędzia, nie z modelu. Łańcuch diff → intents → policy nie rusza więc poziomu; wpływa tylko na typy, flagi i intents w opisie.
- [x] 3. Walidacja sędziego na 118 etykietach właściciela (audyt V5 59 i audyt V8 59): zgodność dokładna i QWK wobec właściciela oraz wobec panelu (72.9% / 0.42). Właściciel akceptuje sędziego, zanim ten oceni cokolwiek nowego. Wpis w `local/judge/RUNS.md`.
  - Wynik (2026-12-21): `judge-v2` = Fable 5.2 + gpt-6.3-astra, spory rozstrzyga DeepSeek V4.1 Flash. Audyt V8 (raz, zamrożony): exact 39/59, dangerous 2, QWK 0.15, przy progu ≥ 40 i ≤ 2. Audyt V5: 44/59, ale strojony na nim. Razem 83/118 (70.3%) wobec panelu 72.9%. Sędzia zaniża „medium” właściciela (9 z 14 na V8). Właściciel przyjął sędziego, bo z perspektywy czasu częściej widzi oceny zawyżone niż zaniżone.
- [x] 4. Etykiety sędziego na V5 (jeśli Q2 = tak). Przeliczenie baz z zapisanych odpowiedzi.
  - Wynik (2026-12-21): `judge-v2` ocenił wszystkie 253 przypadki V5 (127 nowych; Fable i Astra zgodne w 93, reszta rozstrzygnięta). Na wszystkich 253 trafność dokładna i ważone groźne pominięcia: Jev 1.14 58.9% / 28, Gemini v1 63.2% / 38, Gemini v2 59.7% / 31. v2 wobec v1: −3.6 pp [−8.5, 0.9]. Na Twoich etykietach (widok b) bez zmian: 64.8% / 68.4% / 67.5%.

### B. Baseline na V5, obecny prompt
- [x] 5. Na żywo, zgoda z 2026-12-19, po wpisie w `local/models/RUNS.md`: `fe-eval.mjs --live --backend typesafe --model jev-1.14.0` (szum powtórzenia) i `--model jev-1.16.0`. Odpowiedzi Gemini v1 i v2 przenoszę z `evals/.results/` do `local/`.
  Wynik (2026-12-21, widok judge, n 253): 1.14 na żywo 58.5% (Δ wobec nagranej −0.4 pp [−2.1, 1.8]), 1.16 58.5% (Δ wobec 1.14 0.0 [−4.3, 5.1]); dangerousW 29 → 22. Odpowiedzi Gemini były już w `local/answers/` od kroku 1.
- [x] 6. Tabela dla czterech modeli:
  - trafność z CI;
  - dangerous misses, over/under, koszt (b);
  - żądania, błędy, tokeny, opóźnienie;
  - Δ wobec bazy i szum Jev.
  Wynik (2026-12-21, widok judge, trafność / dangerousW): Jev 1.14 58.9% / 28, Jev 1.16 58.5% / 22, Gemini v1 63.2% / 38, Gemini v2 59.7% / 31; tabela w `local/models/RUNS.md`.
- [x] 7. Rozjazdy w parach (1.16 wobec 1.14, v2 wobec v1): przesunięcie skali p na każdym pytaniu czynnikowym i przypadki, w których poziomy się różnią. Analiza błędów tylko na rozjazdach, tryby z liczbami w `local/models/error-analysis.md`, do zatwierdzenia przez właściciela.
  Analiza gotowa (2026-12-21, `local/models/error-analysis.md`), tryby zatwierdzone przez właściciela 2026-12-21. Wspólne tryby: wpływ zmian samego narzędzia zespołu zawyżony (Jev 1.16 najbardziej), podbicia wersji, severe z guardem trafne w 14 z 25, granica feature/core.

### C. Strojenie na dev
- [x] 8. Wrażliwość: które stałe ruszają poziom przy skali p danego modelu. Chodzi o `CONFIDENT_NEED`, `PLAUSIBLE_NEED`, `UNTESTABLE`, odcięcia mediany w `median`/`factorGroup` i `FACTOR_REPEATS` (dla deterministycznego v2 powtórka niczego nie mierzy, więc wystarczy 1). Potem stałe per backend, strojone na V5 z walidacją krzyżową po repo.
  Wynik (2026-12-21): na V5 poziom ruszają tylko kwantyle odczytu `defect_impact` i `complexity` (dziś mediana 0.5); `CONFIDENT_NEED`, `PLAUSIBLE_NEED`, `UNTESTABLE`, kwantyl `behaviour_change` i guard nie zmieniają żadnego poziomu. Jev 1.16 przy 0.35/0.35: 69.2% i 66.0% w dwóch przebiegach (baza 58.9%), dangerousW 23 ≤ 28. Gemini v2 nawet po strojeniu poniżej v1 (Δ −4.0 pp), więc stałe Gemini wracają po kroku 9. Gemini wystarcza 1 powtórzenie.
- [x] 9. `variants` per backend, do 3 rund na model, każda runda jako ramię z wpisem w RUNS.md. Jev dostaje rundy tylko wtedy, gdy 1.16 na obecnym prompcie nie przekracza poprzeczki. Jev nigdy nie dostaje sformułowań pisanych pod Gemini. Wynik: Jev bez rund (właściciel, 2026-12-21: 1.16 przekracza poprzeczkę na samych stałych). Gemini v2: gd3 (wpływ), gd4 (wpływ według tego, co plik robi po uruchomieniu), gd5 (gd4 plus `complexity`). gd5 przy domyślnych stałych 65.2% / dW 36 wobec v1 63.2% / 38 (v1 po strojeniu 64.8% / 35), Δ +2.0 pp [−5.3, 5.9]; widok b 65.9% wobec 68.4%. Cel +5 pp nieosiągnięty.
- [x] 10. Zamrożenie promptu i stałych dla każdego modelu. Wynik: Jev 1.16 na obecnym prompcie, qImpact 0.35, qComplexity 0.35, 2 powtórzenia; Gemini v2 na gd5 (wariant tylko w żądaniu czynnikowym) przy domyślnych 0.5/0.5, 1 powtórzenie. Hashe źródeł w `local/models/frozen.json`.

### D. V9: świeże PR
- [x] 11. Pipeline V8 nie ma w żadnym worktree. Ściągam zestaw `research` z R2 (komenda przez `!`), a potem buduję V9 ze świeżych PR z repo z rosteru. Rozmiar wynika z kroku 1. Sekcję ryzyka wycinam zgodnie z Q1. Wynik (zmiana planu, za radą audytu): reguła losowania zahashowana przed listowaniem; 933 świeże PR z 22 repo, podzielone na dev 303 i zapieczętowany test 630. Slice'y zamrożone raz przez produkcyjny prompt i haiku, wspólne dla wszystkich ramion. Stany budowane produkcyjnym `assess`; równoważność z V5: 253/253 stanów i 707/707 hashy requestów.
- [x] 12. Zaraz po zamrożeniu stanów nagrywam odpowiedzi Jev 1.14 i Gemini v1 na V9, zanim 1.14 zniknie. Potem Jev 1.16 i v2 w zamrożonej konfiguracji. Wynik: Jev 1.14 ×2, Jev 1.16 ×2, Gemini v1 i Gemini v2 na gd6 nagrane na dev i test przed etykietami (0 błędów). gd6 to gd5 z przykładami z V5 zastąpionymi ogólnymi kryteriami (audyt); na V5 61.3% / dW 37 wobec gd5 65.2% / 36.
- [x] 13. Etykiety sędziego na V9 i jeden sprawdzian wobec poprzeczek i bariery z Q3. Wynik (prerejestracja w `local/v9/preregistration.md`, test 630): Gemini v2 gd6 wobec v1 +6.2 pp [4.1, 8.8], dW 79 wobec 89, czyli zastępuje v1 i osiąga cel. Jev 1.16 przy 0.35/0.35 wobec 1.14 +4.1 pp [2.2, 6.1] (powtórka +4.3), ale dW 64 wobec 59: bariera nie trzyma, więc nie zastępuje. Przy domyślnych stałych dW 50, trafność −1.5 pp. Dalej: stałe Jev strojone na V5 i V9-dev z barierą, sprawdzian na nowym V10.
  - Strojenie Jev (2026-12-22, prerejestracja `local/v9/tuning-preregistration.md`, sprawdzone przez niezależnego weryfikatora): żadna para stałych nie daje +5 pp przy dW ≤ bazy. Najlepszy kwalifikujący się punkt (0.5/0.55, praktycznie domyślne) to −2.2 / −1.1 pp łącznie i około −4 pp na V9-dev przy 3–4 groźnych pominięciach mniej. Właściciel 2026-12-22 wybrał rundy brzmienia Jev (krok 9): do 3 rund na V5 i V9-dev, wybór stały przed etykietami V10, jeden sprawdzian na V10 (`local/v10/sampling-rule.md`). Wynik rund (`local/jev-rounds/`, sprawdzone przez niezależnego weryfikatora): zachowana tylko jv1, przy 0.5/0.5 +4.3 / +4.3 pp łącznie wobec 1.14 przy dW 47 / 47 wobec 52 / 54, poniżej +5 pp; na nieczytanych przypadkach zysk nad czystym 1.16 to +1.9 do +2.9 pp. Wybór między 1.16 a 1.16 z jv1 czeka na właściciela.

### E. Produkcja
- [x] 14. Przypięcie modelu w pr_risk (`measuredModels` jak w code-review) i stałe per backend w `factors.ts`. story_signals zostaje na obecnych modelach. Zmiany w `decision.ts` i `providers/*` we wszystkich sześciu kopiach. Wynik: `measuredModels` przypina `gemini-decision-2` i `jev-1.16.0`; brzmienia gd6 (Gemini) i jv1 (Jev, tylko pytanie o wpływ) jako `variants` zapytania czynnikowego. Stałe zostają domyślne dla obu, więc bez struktury per backend; `decision.ts` i `providers/*` bez zmian (variants już były). Właściciel 2026-12-22: Jev 1.16 z jv1, Gemini v2 na wszystkich zapytaniach (v1 jak wycofany), obecny wynik wystarcza bez poprawki V10.
  - Gemini zrobione (2026-12-22): pr_risk przypina `gemini-decision-2`, brzmienie gd6 idzie jako `variants.gemini` tylko w zapytaniu czynnikowym, stałe 0.5/0.5 i 2 powtórzenia jak w pomiarze, więc bez stałych per backend i bez zmian w sześciu kopiach (`variants` już tam są). Jev podpięty tego samego dnia, po decyzji właściciela.
- [x] 15. Dowód równoważności: hash każdego body requestu z produkcji zgadza się z nagranym (`--replay` plus hashe jak w apply-decision). Wynik: `local/v9/equivalence-gd6.mjs` i `equivalence-jv1.mjs` 0 różnic na 4228 zapytaniach czynnikowych (V5, V9-dev, V9-test); `--replay` 0 różnic body; pełny `assess` Gemini v1→v2 na V9-dev w `local/gemini-shift/` (poziomy tylko z zapytania czynnikowego, typy zmian różne w 184/303).
  - Gemini (2026-12-22): `local/v9/equivalence-gd6.mjs`, 0 różnic na 1214 / 1064 / 1950 body (V5 / V9-dev / V9-test); `--replay` Jev 528 stanów, 0 różnic.
- [x] 16. Lekcje i liczby: `.claude/rules/decision-models.md`, `experiment-log.md` (najpierw zapytać o założenie), README zestawu, memory `gemini-decision-2-eval-outcome` i `pr-risk-v6-metric-decision` (nowa miara). Wynik: reguła, README zestawu i dev-kit, docs, memory `gemini-decision-2-eval-outcome` i `pr-risk-v9-outcome`; `experiment-log.md` pominięty (pr_risk go nie ma), `pr-risk-v6-metric-decision` bez zmian (miara się nie zmieniła).
- [ ] 17. `/verify`, commity chirurgiczne. Release tylko na polecenie właściciela, przez skill `release`.
