# apply-decision: progi Gemini v1 i Jev 1.16

## Context
apply-decision ma dziś cztery możliwe modele: Gemini Decision v1 i v2 oraz Jev 1.14 i 1.16. Wszystkie dostają te same pytania (`needs_owner_facts`, `remedy_choice`) i ten sam stan. Nowe modele (v2, Jev 1.16) powinny decydować lepiej. Na razie v2 przegrywa z v1, a Jev 1.16 nie był w ogóle mierzony. TypeSafe zapowiada deprecjację 1.13 i 1.14 w ciągu miesiąca i sam ostrzega, że modele ze strojonymi progami mogą wymagać zmian.
Najpierw budujemy **baseline**: jak każdy z czterech modeli wypada przy obecnym prompcie i kontekście i gdzie się rozjeżdżają. Dopiero potem poprawiamy prompt i kontekst (`variants` per backend w `applyDecisionRequest`, wejście z `applyDecisionInput`), tak żeby Jev 1.16 i Gemini v2 dały wyniki lepsze niż baseline. **Celem jest zastąpienie Gemini v1 przez v2 w produkcji** (i Jev 1.14 przez 1.16). Poprzeczką dla v2 jest baseline v1, a powrót do v1 nie jest wynikiem tego planu. Progi strojone per model są częścią każdego porównania, nie celem samym w sobie.

Co już wiemy z istniejących odpowiedzi (bez nowych wywołań):
- Gemini v1 na holdoucie: 10.2% automatyzacji przy progach z dev. W 18 runach z modelem na żywo działała cenzura: produkcja (gemini-decision-1, 0.1/0.15) zaaplikowała 44 z 89 wysłanych poprawek, a etykietę mają tylko te zapytane. Replay daje p zbliżone do produkcji (mediana |Δp| 0.04–0.05 na 40 dopasowanych). Spadek w runach bez modelu (dev 34.6% → 9.9% w zakresie produkcyjnym) pozostaje niewyjaśniony.
- Próg `facts` 0.1 dla v1 na dev trzymają dwa negatywy o wysokiej pewności (max p 0.11 i 0.14). Progi v1 dostrojone na holdoucie (0.6/0.15) już widzieliśmy.
- Przy około 20 negatywach na zbiór budżet błędów rozstrzyga kilka przypadków. Właściciel wybrał budżet ≤1 błędnego auto-apply na ~500 przypadków, **liczony realnie w LORO** (decyzja z 2026-12-18): `compare.mjs --realized 1` zaostrza progi każdego modelu, aż w sprawdzianie wyjdzie ≤1 błąd.
- Mamy już odpowiedzi Gemini v1 i v2 z obecnym promptem na dev i holdoucie. Brakuje Jev 1.14 (wynik na dev ma ponad miesiąc i nie ma porównania w parach) oraz Jev 1.16.

Zasady danych: prompty poprawiamy tylko na dev (209). Holdout (305) dla Jev jest nowy. Dla Gemini był już użyty raz z obecnym promptem, więc ostateczny prompt sprawdzamy na nim raz, a jako naprawdę niezależny sprawdzian służą świeże runy po 2026-12-18.

## Kroki
### A. Baseline: obecny prompt, cztery modele
- [x] 0. Przenieść ten plan do `.ai/plans/apply-decision-cutoffs.md`.
- [x] 1. Jev 1.14 i 1.16 na dev i holdoucie, na żywo (zgoda właściciela z 2026-12-18; 2 × 514 = 1028 żądań): `run.mjs --backend typesafe --model jev-1.14.0|jev-1.16.0 --prompts current`. Przed startem dopisuję komendy do `local/baseline/RUNS.md`. Gemini v1 i v2 bierzemy z istniejących odpowiedzi. Wynik: 1028 żądań, 0 nieudanych, 14 s przy concurrency 4 na ramię.
- [x] 2. Uzupełnić `metrics.mjs` (tylko narzędzie ewaluacji, produkcja bez zmian):
  - drobniejsza siatka progów, krok 0.025 w zakresie 0.05–0.3, plus pełny zakres Jev;
  - górna granica odsetka przepuszczonych negatywów;
  - nowy skrypt porównawczy dla par modeli na tych samych przypadkach.
- [x] 3. Tabela baseline dla każdego modelu, osobno dla dev i holdoutu:
  - AUC z CI;
  - automatyzacja i błędy przy dzisiejszych progach;
  - automatyzacja przy budżecie ≤1 na ~500, z progami strojonymi per model w LORO na dev+holdout (to wyrównuje warunki między modelami);
  - liczba żądań, błędy, koszt, opóźnienie p50/p90.
- [x] 4. Rozjazdy między modelami (wynik: `local/baseline/compare-production-realized1.txt`; powtórka Jev na dev: `compare-retest-dev.txt`):
  - korelacja rang wyniku bramki dla każdej pary;
  - średnie p na etykietę, czyli kalibracja i przesunięcie skali;
  - porównanie przy tym samym poziomie automatyzacji: które przypadki model A puszcza, a B pyta, i ile z nich to negatywy;
  - sparowany bootstrap po runach dla AUC i automatyzacji: 1.16 względem 1.14, v2 względem v1, najlepszy Jev względem najlepszego Gemini.
- [x] 5. Analiza błędów na dev, wyłącznie na przypadkach rozjazdu z kroku 4. Szczególnie: poprawki, które v1 puszcza, a v2 lub 1.16 pyta, oraz negatywy, które któryś model puszcza. Otwarte kodowanie, potem tryby błędów z liczbami w `local/baseline/error-analysis.md`. Tryby zatwierdzone przez właściciela 2026-12-18. Przy okazji: zakres produkcyjny (bez security/spec/boy-scout) jest teraz domyślny w `metrics.mjs` i `compare.mjs` (wspólne `alwaysWalked` w `apply-decision.ts`).

### B. Dostrojenie promptu i kontekstu (dev)
- [x] 6. Na podstawie trybów z kroku 5 przygotować `variants` per backend (Jev 1.16, Gemini v2) w `applyDecisionRequest` (`hooks/apply-decision.ts`; pole `DecisionRequest.variants` już istnieje w `decision.ts`) oraz ewentualne zmiany wejścia w `applyDecisionInput`, korzystając z `/agent-engineer:agent-design` i `agent-prompting`. Każda wersja to osobne ramię w `run.mjs --prompts`, uruchamiane na dev, z wpisem w RUNS.md. Zrobione: gd4 (v2), jv1 i jv2 (Jev; `decision-prompt-version.mjs` przyjmuje teraz `jv<n>` dla typesafe).
- [x] 7. Iteracje tylko na dev, ze stałym budżetem około 3 rund na model. **Miara postępu na dev (decyzja właściciela z 2026-12-18): AUC (szum powtórzenia ±0.02, mierzony na Jev) plus liczba naprawionych przypadków z trybów A i B.** Pełne kryterium z CI liczymy dopiero na połączonych danych w kroku 8. Kryterium dla v2: automatyzacja w LORO przy budżecie ≤1 co najmniej taka jak u v1-baseline (sparowany bootstrap, dolna granica różnicy nie poniżej −2 pp) i AUC nie gorsze w granicach CI. Kryterium dla Jev 1.16: to samo względem 1.14. Jeśli v2 po 3 rundach nie dochodzi do v1, nie wracamy do v1. Raportuję, który tryb błędów zostaje, i proponuję następną rundę albo zmianę kontekstu wejścia. Wynik: gd4 w 1. rundzie dał AUC 0.835 wobec 0.817 dla v1 na dev; jv1 i jv2 mieszczą się w szumie, więc Jev 1.16 zostaje na wspólnych pytaniach.
- [x] 8. Zamrozić najlepszą wersję i progi per model, potem jedno sprawdzenie na holdoucie (dla Gemini drugie użycie, oznaczone jako takie). Raport: baseline kontra nowa wersja, z CI. Wynik: na holdoucie przy progach z dev v2+gd4 18.1% wobec v1 12.8% (Δ +5.3 pp, CI 0.4..9.3), 0 błędów; Jev 1.16 38.7% z 1 błędem.

### C. Produkcja i sprawdzian
- [x] 9. Przejście apply-decision na nowe modele. Zmiany:
  - `THRESHOLDS` per backend;
  - Jev 1.16 tylko w code-review, przez domyślny `typesafe_model` w `plugins/code-review/hooks/register.ts` (wspólna kopia `typesafe.ts` zostaje bez zmian); zrobione przez `measuredModels` tylko w `decideWalk`, więc `change_types` zostaje na starych modelach. Wspólny `providers/index.ts` (×6) przekazuje teraz `gemini_model`, bez zmiany zachowania w innych pluginach;
  - Gemini v2 (`gemini-decision-2`) z wariantem i progami z kroku 8 zamiast v1 dla apply-decision, kiedy spełnia kryterium z kroku 7. Progi: typesafe 0.175/0.75, gemini 0.25/0.125 (wybór właściciela po review; wcześniej 0.065/0.5). Zapytania produkcyjne są bajtowo zgodne z ocenianymi (723/723). Wynik przy progach z produkcji: Gemini v2+gd4 26.2% / 0 błędów (holdout 23.8%), Jev 1.16 35.7% / 0, oba in-sample; bez runów z cenzurą 26.1% i 36.8%, 0 z 28 negatywów. v2 jest deterministyczny per zapytanie, więc zapas 0.023 do najbliższego negatywu zależy tylko od zmian w wysyłanym kodzie; jest mniejszy niż przesunięcie 0.04 zmierzone na v1, ryzyko zaakceptowane do kroku 10. `apply_decision` zawsze pyta zmierzone modele, `typesafe_model` ustawia tylko `change_types`.
- [ ] 10. Świeży sprawdzian na runach start-cr po 2026-12-18 przy zamrożonych progach, osobno runy z modelem i bez. Zmierzyć przesunięcie p Gemini v2 między replayem a produkcją i porównać z zapasem 0.023. Wcześniej sprawdzić, czy transkrypty zawierają wyniki `apply_decision`, żeby dało się etykietować auto-apply po fakcie. Release dopiero po tym kroku.
- [x] 11. README ewaluacji, notatka w pamięci, `CHANGELOG` [Unreleased], `/verify`, commity `fix(code-review):` / `test(code-review):`. Bez pusha. Zrobione: testy weszły razem ze zmianą produkcyjną w `fix(code-review):`, narzędzia ewaluacji w `chore(code-review):`.

## Weryfikacja
- Każde ramię: komenda w RUNS.md, 0 nieudanych żądań albo ich liczba w raporcie, koszt i p50/p90.
- `metrics.mjs` i skrypt porównawczy drukują dla każdego ramienia AUC z CI, LORO przy budżecie ≤1 i górną granicę przepuszczonych negatywów, a dla par modeli różnice z sparowanego bootstrapu.
- `/verify`: `node scripts/verify-plugins.mjs`, `claude plugin validate plugins/code-review`, `claude plugin test plugins/code-review`.

## Pliki
`plugins/code-review/hooks/apply-decision.ts` (variants, THRESHOLDS, wejście; `decision.ts` bez zmian), `hooks/register.ts` (domyślny model Jev), `evals/apply-decision/{run,metrics}.mjs`, nowy `prompts-*.mjs`, `local/baseline/` (git-ignored).
