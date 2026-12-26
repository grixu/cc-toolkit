# compaction (fast-jev-compaction): Jev 1.16 i Gemini Decision 2

## Context
Hook `session.compact` pluginu fast-jev-compaction pyta model decyzyjny o każde wywołanie narzędzia poza przypiętymi wiadomościami: `call_<id>` (wywołanie zostaje) i `result_<id>` (pełny wynik zostaje), `src/compact.ts:61-70`. Próg `keepThreshold` 0.5 jest wspólny dla backendów i pytań. Gemini idzie przez `geminiAsker` bez modelu, więc `gemini-decision-1`. Jev idzie przez `jevAsker` i `buildJevRequest` z `config.model`, domyślnie `jev-latest` (`src/request.ts:4`). Celem są `gemini-decision-2` i `jev-1.16.0`, każdy z własnym brzmieniem i kontekstem. Zostanie na `gemini-decision-1`, `jev-1.14.0` albo `jev-latest` nie jest wynikiem.

Procedura: `.claude/rules/decision-models.md`, „How to run the move”: research przed brzmieniem, `agent-engineer:agent-reviewer` przed każdym przebiegiem na żywo, reguła progu i reguła zostawienia rundy zapisane przed rundą, log przeczytanych przypadków, izolacja autorów per backend, status każdego wywołania sprawdzany przed czytaniem wyników, świeży weryfikator liczb.

## Diagnoza przed planem (2026-12-25, za darmo, na odpowiedziach z 2026-12-17)
Skrypt: `plugins/fast-jev-compaction/evals/compaction/local/diag/diag.mjs`.
- p Gemini v2 leżą przy podłodze: mediana `result_*` 0.017–0.019, 90. percentyl 0.045–0.049 (v1: 0.151 / 0.281). Próg 0.5 usuwa więc wszystko.
- Zapytanie niesie medianę 100 pytań (maks. 229) wobec jednego stanu ~25k tokenów. p rośnie z pozycją wywołania (AUC późne vs wczesne 0.58–0.66).
- AUC `result` dla `used` i `refetched` osobno jest tak samo przypadkowe (0.40–0.68); rozbicie etykiety nie tłumaczy wyniku.
- Stan pokazuje argumenty każdego ocenianego wywołania, ale przycięte: mediana 60 znaków JSON (25 z 57 stanów dopasowanych po skróceniu tekstów, 8 przy argumentach ≤ 60 znaków). Model widzi zwykle początek ścieżki, nie zawsze całą, i nigdy treści wyniku.
- Bez modelu: „to wynik `Read`” ma AUC 0.744 (dev) i 0.797 (holdout), wyżej niż każde ramię. Świeżość: 0.643 / 0.523. Rozmiar: 0.582 / 0.592.
- **Baseline „zostaw tylko `Read`” w 18 z 57 kompakcji redukuje poniżej `minReductionRatio` 0.25**, więc plugin wraca wtedy do zwykłego podsumowania. „Usuń każdy wynik”: 6 z 57 (to podłoga każdej polityki). Ramiona Gemini przy 0.5: 0 z 57.
- Wewnątrz warstw (`Read` / reszta) są tylko po 5 nieużywanych `Read` na split, więc AUC w warstwie `Read` to szum.
- Runner (`run.mjs` → `runSuite`) wysyła Jev przez wspólny `hooks/providers/typesafe.ts` i `toDecisionRequest`, a produkcja przez `jevAsker` i `buildJevRequest` (inny kształt body, pytania `noul`). Pomiar Jev runnerem w obecnej postaci nie mierzy produkcji.

## Decyzje właściciela (2026-12-25)
- **Poprzeczka** (zaakceptowana propozycja, z poprawką z diagnozy niżej do potwierdzenia): mniej usuniętych potrzebnych wyników niż „zostaw tylko `Read`” na tym samym zbiorze, najwyżej 10% zostawionych nieużywanych, AUC co najmniej jak `Read` na tym samym zbiorze (0.80 na holdoutcie, 0.744 na dev) i powyżej starego modelu tego samego backendu.
- **Etykiety:** oznacza agent, ta sama metoda co `local/extract/`, także świeży sprawdzian. Właściciel nie ocenia ślepo.
- **Kontekst:** najpierw argumenty wywołania (dziś i tak idą w stanie), potem 300 znaków początku wyniku za opcją i ze zdaniem w README; to drugie wymaga odbudowania przypadków z sesji z tą samą redakcją.
- **Sprawdzian:** świeże kompakcje z sesji po 2026-12-17, oznaczone przez agenta.
- **Przebiegi na żywo:** Jev 1.16 po 2 przebiegi na ramię, Gemini v2 po jednym na rundę, około 3 rund na backend. Od 2026-12-25 nic więcej na `jev-1.14.0` ani `gemini-decision-1`: ich baseline'y z dev są zapisane i wystarczą.
- **Model:** przypięte `jev-1.16.0` i `gemini-decision-2`, opcja `model` usunięta.
- **Wspólny `typesafe.ts`:** domyślny `jev-1.16.0` we wszystkich sześciu kopiach w tej sesji.
- **Każdy backend dostaje własne brzmienie i kontekst.**

## Poprzeczka, poprawka do potwierdzenia (wynik diagnozy)
„Zostaw tylko `Read`” w 32% kompakcji nie daje redukcji, więc liczony sam jest za tani. Proponuję mierzyć każdą politykę na trzech liczbach, na tym samym zbiorze, przy progu z reguły:
1. usunięte potrzebne wyniki (ważone) mniej niż u `Read`, przy czym kompakcja poniżej 0.25 liczy się jako „nic nie usunięto”, bo wtedy działa zwykłe podsumowanie;
2. zostawione nieużywane ≤ 10%;
3. kompakcje poniżej 0.25 redukcji ≤ 10% (dziś podłoga to 6 z 57, czyli 10.5%, więc w praktyce: nie więcej niż „usuń każdy wynik”).
AUC raportuję z przedziałem z bootstrapu par po sesjach wobec `Read` i wobec starego modelu; przy ~25 potrzebnych i ~26 nieużywanych na dev przedział to około ±0.12, więc AUC jest wskaźnikiem postępu, a decyzję niosą punkty 1–3.

## Zbiory
- **dev:** 57 kompakcji (25 dawnego dev + 32 dawnego holdoutu). Holdout jest zużyty dla Gemini (2026-12-17), więc łączę go z dev, a wszystko na nim raportuję jako w próbie, z leave-one-session-out dla progów. Rundy brzmienia piszą autorzy na dawnym dev (25); dawny holdout zostaje dla nich nieprzeczytany i na nim raportuję Δ.
- **sprawdzian:** świeże kompakcje z logu pluginu i transkryptów po 2026-12-17, wybrane i oznaczone metodą z `local/extract/`, z redakcją sekretów i e-maili, z zapisem, co produkcja wtedy zostawiła (cenzurowanie: wynik usunięty na żywo mógł wyjść tylko jako `refetched`). Przy ekstrakcji od razu zapisuję początki wyników (300 znaków po redakcji), żeby nie wracać do sesji. Rozmiar podaję przed zamrożeniem; używam go raz.

## Reguła progu (zapisana przed pierwszym strojeniem)
Per backend osobny `keepThreshold` dla `call` i dla `result`, siatka 0.01–0.95 co 0.01, na dev, dla Jev oba przebiegi razem.
1. Odrzuć progi z kompakcjami poniżej 0.25 redukcji powyżej podłogi „usuń każdy wynik” (6 z 57).
2. Odrzuć progi, przy których zostawione nieużywane > 10% (ważone).
3. Wybierz próg z najmniejszą liczbą usuniętych potrzebnych (ważone); przy remisie wyższy próg.
4. Margines: dla Gemini (deterministyczny) najbliższy potrzebny wynik nie może leżeć w odległości < 0.02 pod progiem; jeśli leży, podnieś lub obniż próg do pierwszego, który spełnia 1–3 z tym marginesem.
Obok raportuję leave-one-session-out i ile jednostek przesuwa krok 0.01.

Poprawka 2026-12-25 (przed jakąkolwiek rundą, po baseline'ach): 6 z 57 kompakcji zostaje poniżej 0.25 nawet przy usunięciu każdego wyniku, więc przy liczeniu ich jako „nic nie usunięto” każda polityka zostawia ≥ 11.1% nieużywanych i limit 10% jest nie do spełnienia (stara reguła: żadne ramię nie ma progu). Te 6 kompakcji nie wchodzi do stawek (51 ocenianych); `analyze.mjs` z `KEEP_FLOOR=1` liczy po staremu.

## Reguła zostawienia rundy
Runda zostaje, gdy spełnia punkty 1–3 poprzeczki na dev, a wśród takich wygrywa mniej usuniętych potrzebnych, potem mniej zostawionych nieużywanych, potem wyższe AUC. Δ na przypadkach nieczytanych przez autora raportuję obok. Runda z brzmieniem przeniesionym z wcześniejszych rund (gd2) jest dopasowana w próbie.

## Kroki
- [x] 0. Odpowiedzi właściciela na pytania z handoffu (2026-12-25).
- [x] 1. Plan przyjęty przez właściciela, z poprawką poprzeczki i założeniami (a)–(c) (2026-12-25).

### A. Narzędzia i stare modele, póki odpowiadają
- [x] 2. Jedno bezpośrednie wywołanie: na jaki model odpowiada dziś `jev-latest` (model z odpowiedzi).
- [x] 3. `run.mjs`: oba backendy przez produkcyjne askery (szew wariantów per backend dojdzie z pierwszą rundą, która go potrzebuje) (`jevAsker`, `geminiAsker`) z nagrywającym `fetch`; hash body, model z odpowiedzi, status i czas każdego wywołania, `--backend`, `--model`, `--variant`; odpowiedzi do `local/models/answers/`. Szew per backend: `questionsFor` i kontekst stanu dostają wariant backendu przez opcję, którą woła i hook, i eval (klucze `call_<id>`/`result_<id>` bez zmian), żeby hashe dało się porównać 1:1.
- [x] 4. Odpowiedzi z 2026-12-17 przeniesione z `evals/.results/compaction/` do `local/models/answers/`, `models` i `diag` dopisane do `paths` w `eval-data.json`. Sprawdzam, czy body Gemini v1/v2 z nowego runnera mają te same hashe co 12-17; gdzie tak, nie powtarzam przebiegu.
- [x] 5. Baseline na dev (57): Jev 1.14 ×2, Jev 1.16 ×2 na obecnych pytaniach; Gemini v1 i v2 z odpowiedzi 12-17 (nowy przebieg tylko przy niezgodnych hashach).
- [x] 6. Zmieniona decyzja (2026-12-25, pod celem właściciela): kompakcje po 2026-12-17 to w ~98% wywołania `REPL`/`Poll` (tryb REPL; hook nie widzi wywołań z wnętrza skryptu, rekordy `isVirtual`), więc „zostaw tylko `Read`” = „usuń wszystko” i poprzeczki nie da się tam sprawdzić. Sprawdzian: 72 kompakcje ze 110 sesji z puli 407 dokładnie odtworzonych, spoza 57 przypadków, nietknięte przez żaden model, autora ani próg (`local/check/sample-pool.mjs`, 143 wywołania tymi samymi warstwami), oznaczone przez agenta (`brief-labeller.md`). Zbiór REPL zostaje jako kontrola bez etykiet (redukcja i powroty przy zamrożonych progach). Dawna treść: Ekstrakcja świeżego sprawdzianu (wyżej), skład zamrożony w `local/check/`. Bez nagrywania starych modeli (decyzja właściciela 2026-12-25: stare wersje nie są już mierzone; ich wyniki z dev zostają jako poprzeczka historyczna).

### B. Analiza
- [x] 7. Próg z reguły dla każdego modelu i porównanie z poprzeczką. Model, który przechodzi już tu, nie dostaje rund. — R3 per backend fitted by the registered rule; FREEZE 2 in RUNS.md.
- [x] 8. Pary 1.14↔1.16 i v1↔v2: histogram p, AUC per pytanie, zależność p od pozycji i liczby pytań w zapytaniu, rozjazdy. Analiza błędów tylko na rozjazdach, w osobnych plikach per backend. — local/models/pairs.mjs: v1→v2 AUC 0.48→0.53, 1.14→1.16 0.47→0.50; nowe modele ostrzejsze przy 0 i bardziej zależne od pozycji; analiza na rozjazdach zastąpiona rundami brzmienia.
- [x] 9. Research wskazówek promptowania i kontekstu dla Jev 1.16 i Gemini v2: `research-*.md` z pr_risk, story-gate, proof-signals, skill-choice, change-types i dokumentacja (Gemini Decisions API, TypeSafe). Cytowany w analizie błędów rundy. — research cytowany w nagłówkach brzmień (local/r1/wording-*.mjs): przewodnik Decisions, notatki research-*.md z poprzednich migracji.

### C. Rundy kontekstu, potem brzmienia (dev, per backend, do ~3 na backend)
Kolejność zmieniona 2026-12-25 po próbie z oczywistymi przypadkami (`local/models/probe/obvious.mjs`): modele mówią „tak” (0.91–0.99) o logu, którego nie da się powtórzyć, a „nie” (0.04–0.05 dla nowych) o `Read` potrzebnym do następnej edycji, bo pytanie `result_*` wyklucza każdy wynik, który da się pobrać ponownie, a metryka liczy ponowne pobranie jako kosztowne usunięcie. Pierwsza runda to więc brzmienie pytania `result_*` zgodne z metryką (krok 14), przed zmianami kontekstu 11–13.
- [x] 9a. (zrobione: gpt-6.2-sol na 50 wywołaniach, 34/50 zgodnych; potem ponowne etykietowanie całego dev briefem v2, 101/112 zgodnych z etykietami 12-17) (w toku: gpt-6.2-sol przez collegium, 50 wywołań: wszystkie oznaczone `Read` i trzy wyniki Bash przy progu, `local/models/second-label/`) Drugi etykietujący (założenie a) przed pierwszą rundą: ~40 wywołań z dawnego dev, czyta późniejsze tury, nie skrót `seen` z `evidence.mjs`.
- [x] 9b. `analyze.mjs` liczy jak `decideCall` z dwoma progami, sprawdzone odtworzeniem przez `compact()` (Δ 0). Budżet na usunięte potrzebne wywołania ustala właściciel; do tego czasu `call` nie usuwa nic (próg 0).
Kolejność kandydatów, jedna zmiana na raz, każda jako ramię z wpisem w `RUNS.md` i review agent-reviewera przed przebiegiem:
- [x] ~~10. Mniej pytań na zapytanie~~ odrzucone 2026-12-25: jedno wywołanie na zapytanie nie ruszyło ani p, ani AUC (Gemini v2 0.579 → 0.596, Jev 1.16 0.497 → 0.470). Dawna treść: Mniej pytań na zapytanie: tylko pytania `result_*` dla wyników, które produkcja może skrócić, i/lub mniejsze batche (np. ≤ 20 wywołań) wobec tego samego stanu; mierzę spłaszczenie p i AUC.
- [x] 11. Argumenty wywołania przy pytaniu (ścieżka, komenda, do ~200 znaków) zamiast samego id, plus informacja, czy ten sam plik był później edytowany lub czytany ponownie w sesji. — zastąpione przez R5 (fakty z kodu), odrzucone.
- [x] 12. Sygnał „co dalej”: ostatnia odpowiedź asystenta obok trzech ostatnich promptów w `goal`. — R8 (tylko Gemini): LOSO 62.2% vs R3 69.3%, ale na sprawdzianie 2 w najbliższym dopasowanym punkcie 64.4% vs 63.4%; według reguły R3 zostaje.
- [x] 13. Za zgodą z decyzji (już udzieloną) i po odbudowaniu przypadków z `local/extract/`: 300 znaków początku wyniku przy pytaniu, za opcją, ze zdaniem w README. — R6 z początkami wyników, odrzucona; produkcja nie wysyła treści wyników.
- [x] 14a. Runda R1 (wynik w `local/models/RUNS.md`: pytanie o trwającą pracę AUC 0.78 Gemini / 0.73 Jev, `basis` na poziomie losu zalewa max; poprzeczki nie przechodzi, wiąże limit powrotów do podsumowania). Runda R1 (zgoda właściciela 2026-12-25): cztery pytania na wynik zamiast `result_*`: `open_work`, `decision_basis`, `current_status`, `superseded` (to ostatnie dla plików liczy kod: późniejszy `Read`/`Edit` tej samej ścieżki), pozycja wywołania podana przez kod w treści pytania; łączenie w kodzie: zostaje, gdy któryś z 1–3 ≥ swój próg i wynik nie jest nieaktualny. Bez klauzuli „ponowne uruchomienie nie wystarczy”. Najpierw za darmo sygnały kodu na etykietach, potem jedno brzmienie per backend, AUC per pytanie.
- [x] 14b. R2 (kontekst „strata” bez „zawsze można powtórzyć”, bez `basis`) odrzucone: podniosło p nieużywanych. R3 (samo pytanie o trwającą pracę, kontekst produkcyjny) na żywo: Gemini 63.1%, Jev 65.8% usuniętych potrzebnych przy limitach; najlepsza runda. Podgląd offline z bonusem z kodu dla `Read` edytowanego pliku: Gemini 41.1%, Jev 50.1% (w próbie).
- [x] 14c. R4 (szersze `result_` o treści referencyjne) odrzucone: Jev zawyżył nieużywane `Read` (mediana 0.30 → 0.71–0.78), Gemini 75.3%. Reguła bonusu na R3: Gemini bonus 0.2, zagnieżdżone LOSO 41.1% (ten sam wybór w 51/51 foldach); Jev bez bonusu (zagnieżdżone 68.0%, 15.5% nieużywanych). Skok Gemini przy b 0.2→0.3 to trzy wyniki Bash o wadze 98 przy progu.
- [x] 14d. R5: fakt z kodu w `result_` (późniejsze wywołania edytujące lub czytające ten sam plik, `local/r1/facts.mjs`); szew `questionsFor(call, totalCalls, calls)`, hashe produkcji bez zmian (146/146). — R5, odrzucona (gorsza od R3 z bonusem).
- [x] 14. Brzmienie per backend (Jev przez swój wariant w `buildJevRequest`, Gemini przez swój wariant w `geminiAsker`). Autor loguje otwarte przypadki, autor jednego backendu nie widzi plików ani raportów drugiego (sprawdzam w transkrypcie), a brief nie nazywa plików drugiego backendu. Przed rundą wypisuję każdy potrzebny wynik pod progiem, który runda by zostawiła. — R1–R7; najlepsza R3 na obu backendach.

### D. Zamrożenie, sprawdzian, wpięcie
- [x] 15. (2026-12-25, `local/models/RUNS.md` „v2 labels on dev … and FREEZE”: Gemini R3 + bonus 0.2 przy 0.30, Jev R3 uśredniony ×2 + bonus 0.3 przy 0.69; kontrola szumu Jev na parze c/d nie przeszła) FREEZE per backend (kontekst, brzmienie, progi `call`/`result`) w `RUNS.md` przed oceną sprawdzianu.
- [x] 16. (2026-12-25, nie przeszedł: Gemini 75.0% / 13.5% / 6, Jev 65.8% / 13.4% / 6 wobec „tylko Read” 56.5% / 18.7% / 12; AUC 0.80 / 0.86) Jeden sprawdzian: nowe modele przy zamrożonych progach wobec `Read` i „usuń każdy wynik” na tym samym zbiorze; z cenzurowaniem. Starych modeli na sprawdzianie nie ma (decyzja 2026-12-25).
- [x] 17. Wpięcie: przypięte `gemini-decision-2` i `jev-1.16.0`, opcja `model` usunięta, progi per backend i per pytanie w kodzie (`plugin.json` opisuje `keepThreshold` tak, jak będzie działał), warianty per backend, ewentualna opcja początków wyników; `plugin.json`, README, CHANGELOG `[Unreleased]`, docs EN/PL. — src/wordings.ts, cutoffs per backend, Jev pytany 2×, opcje keepThreshold i model usunięte; docs EN/PL.
- [x] 18. Domyślny model we wspólnym `hooks/providers/typesafe.ts` → `jev-1.16.0` we wszystkich sześciu kopiach. Przedtem sprawdzam w każdym pluginie, kto korzysta z domyślnego bez przypięcia, i wymieniam to w raporcie. — decec45b: domyślny jev-1.16.0 w sześciu kopiach; collegium (model-choice, jedyny użytkownik domyślnego) przypięte jawnie do jev-1.14.0 do czasu swojego pomiaru.
- [x] 19. Zgodność z produkcją: hash każdego body z hooka wobec hashy z `run.mjs`, oba backendy, dev i sprawdzian. — dev 57/57, check-1 72/72, check-2 33/33, oba backendy.
- [x] 20. Testy modu (`claude plugin test`), `verify-plugins`, `claude plugin validate`. — 40/40, verify-plugins OK, validate OK, docs build OK.
- [x] 21. Świeży weryfikator (agent-engineer) wszystkich raportowanych liczb. — VERIFY.md: liczby potwierdzone; poprawki (6 pp na wynik, punkt dopasowany Gemini) dopisane.
- [x] 22. Lekcje: reguła (sekcja „What compaction added”, tylko nowe i ogólne), README zestawu, memory `gemini-decision-2-eval-outcome`; `pnpm eval:data push fast-jev-compaction/compaction`, `/verify`, commity chirurgiczne na `feat/gemini2` (PR #99), bez push. — commity 89385c81, 2eaa4f38, 3498db71; R2 10ba742f; bez push.

## Założenia do cofnięcia przez właściciela
- (a) Bez ślepej oceny właściciela proponuję drugiego etykietującego na innym modelu (np. gpt-6.3-astra przez collegium) dla ~40 wywołań z dawnego dev; rozbieżne etykiety nie liczą się. Jeśli to za drogo, zostają etykiety agenta i to piszę przy wynikach.
- (b) Holdout z 2026-12-17 dołączam do dev (w próbie, leave-one-session-out); jedynym sprawdzianem jest świeży zbiór.
- (c) Sprawdzian jest mały i oznaczony przez agenta; certyfikuje kierunek, nie poziom. Rozmiar podaję przed zamrożeniem i wtedy decydujesz, czy go puszczać.

## Stan 2026-12-25 wieczór

- Etykiety końcowe panelu (Opus + gpt-6.2-sol, spory: glm-5.4 i gpt-6.3-astra) na dev + sprawdzianie 1. gpt w 45 etykietach „potrzebny” powołał się tylko na kopie wiadomości, które Claude Code wkleja po granicy kompakcji.
- Reguła dwóch progów (limit dopasowania 0.08): żadne ramię nie przechodzi warunku 1 (najlepsze: Jev R3 66.8%, Gemini R3 69.3% wobec 64.4% przy „tylko Read”). Przy limicie 0.10, liczonym obok, Gemini R3 61.7% i Jev R3-b 62.8% przechodzą.
- Stare modele na tych samych etykietach: v1 90.6%, 1.14 96.8%; nowe w rundzie R3: 61–67%.
- Bez zamrożenia, sprawdzian 2 nietknięty. Czekam na decyzję właściciela o warunku 1 (`local/models/RUNS.md`, wpis „panel labels final”).
- R7 (pytanie wprost o powrót do treści): gorsze od R3 na obu backendach; mieszanki offline też nie przechodzą. Rundy brzmienia zatrzymane regułą; najlepsze pozostaje R3.

Decyzja właściciela 2026-12-25: założenie A (porównanie z „zostaw tylko Read” w tym samym punkcie) zaakceptowane; wpięcie R3 na obu backendach zostaje.
