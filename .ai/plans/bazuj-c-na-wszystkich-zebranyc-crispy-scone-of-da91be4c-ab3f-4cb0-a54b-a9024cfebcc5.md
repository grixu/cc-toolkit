# deep-research: plan skilla

## Context

Porównaliśmy cztery podejścia do deep-researchu (Claude Code, Gemini Demolab, GPT Researcher, Parallel w Codex) na jednym pytaniu o runnery GitHub Actions. Analizy i oceny są w R2 pod `plugins/deep-research/evals/local/{analysis,quality-eval}/`. Wnioski:

- **Najwyższą trafność** miały podejścia z weryfikacją na poziomie pojedynczego claimu:
  - Parallel: 35/35, każde pole ma własne `basis` z cytatem.
  - Claude Code: 24/25, trzech refuterów i domyślnie `refuted=true`.
- **Bez weryfikacji** trafność spada. GPT Researcher miał 16/25, urwany raport i martwe linki z redirectów.
- **Pokrycie tematu** najlepiej dawała jawna lista pytań, które trzeba zamknąć (Demolab, 8/9 kryteriów). Za to krótki raport Claude Code pominął 3 kryteria.
- **Żadne podejście nie domyka luk drugą rundą.** Demolab znalazł zmianę `pull_request_target` z 2026-12-02 i zostawił ją w „Unresolved”.
- **Spójność raportu nikt nie sprawdza.** Podsumowanie Demolab mówi „$0–$70”, a tabela pokazuje $102.

Repo ma już plugin `researcher` v0.1.2: Dynamic Workflow, Assessor, Verifier przy depth=deep, follow-upy i rozszerzalny HTML. Zgodnie z decyzją budujemy **nowy plugin `deep-research`** na scaffoldzie z PR #101. Z `researcher` przenosimy tylko sprawdzone elementy.

Decyzje właściciela (2026-12-21):
- osobny plugin;
- artefakt konfigurowalny, domyślnie claude-artifacts, alternatywnie lokalny HTML;
- Jev 1.16 i Gemini Decision 2 działają jako **panel**;
- rozmiar tematu ustala **automat**, bez pytania (można go nadpisać flagą).

## Kryteria sukcesu (proponowane, do potwierdzenia na pierwszym evalu)

| Kryterium | Próg | Jak mierzone |
|---|---|---|
| Trafność sprawdzonych claimów | ≥ 0,95 (dolna granica CI ≥ 0,85) | rubryka claim-by-claim z `quality-eval` względem fact-sheetu |
| Pokrycie kryteriów pytania | ≥ 8/9 na pytaniu o runnery, ≥ 85% w zbiorze | checklista na każde pytanie |
| Cytat popiera claim | ≥ 7/8 losowych cytowań | oceniający otwiera stronę |
| Kompletność artefaktu | 100%: wszystkie sekcje są, każdy `[n]` ma źródło, 0 martwych linków, brak ucięcia | kod |
| Spójność wewnętrzna | 0 sprzeczności liczb między podsumowaniem a tabelami | kod (liczby z jednostką) i panel |
| Świeżość | zmiany < 12 mies. w źródłach oficjalnych są w raporcie albo w „Otwartych kwestiach” | checklista |
| Koszt / czas | mały ≤ 10 min, średni ≤ 25 min, duży ≤ 60 min; tokeny raportowane zawsze | log workflow |

## Architektura

**Dlaczego workflow, a nie jeden agent:** zakres raportu wykracza poza jeden kontekst, retrievery są niezależnymi odczytami, a pisze jeden agent. To układ lead + równoległe czytniki + jeden pisarz. Pojedynczy agent nie zmieści dużego tematu. Gotowe `/deep-research` i Parallel są czarnymi skrzynkami, bez bramek i bez kontroli źródeł.

### Pipeline (Dynamic Workflow `workflows/deep-research.js`, uruchamiany przez skill)

1. **Brief** (skill, w kodzie): pytanie, język, `--size` (opcjonalne nadpisanie), folder `./research/<slug>/`.
2. **Rozmiar** (panel decyzyjny, pytanie typu `choice` small/medium/large z kryteriami opisanymi w pytaniu). Przy braku zgody wybierany jest większy rozmiar. Rozmiar ustawia stałe w kodzie:

   | | small | medium | large |
   |---|---|---|---|
   | pod-pytania | ≤ 3 | 4–6 | 7–12, grupowane w sekcje |
   | max rund | 1 + 1 domykająca | 2 + 1 | 3 + 1 |
   | retrievery na rundę | 3 | 5 | 8 |
   | fetch na retriever | 6 | 10 | 12 |
   | weryfikacja | panel; refuter tylko przy sporze | panel; refuter dla claimów krytycznych | panel; 3 refuterów dla krytycznych |

3. **Plan** (LLM): pod-pytania jako **lista pokrycia**, każde z kryterium „zamknięte, gdy…”. Do każdego dochodzi **zapytanie o świeżość**: „zmiany/deprecjacje w ostatnich 12 mies.”.
4. **Retrieval** (równoległe agenty, firecrawl search/scrape, fallback WebSearch/WebFetch):
   - każde znalezisko to claim + **dosłowny span dowodowy** + URL po rozwinięciu redirectów + trust tier + data;
   - schemat jak `RETRIEVER_SCHEMA` i `mergeRound` z `plugins/researcher/workflows/research.js`.
5. **Weryfikacja** (kod, potem panel, potem LLM):
   - **kod:** span występuje w pobranej treści, URL odpowiada 2xx, deduplikacja;
   - **panel, binary „span popiera claim”:** Jev 1.16 i Gemini Decision 2. Gdy oba są poza pasmem niepewności i się zgadzają, claim zostaje przyjęty albo odrzucony;
   - **spór albo pasmo:** LLM refuter z `refuted=true` jako domyślnym założeniem i głosowaniem (wzór Claude Code);
   - **claimy krytyczne** (liczby, ceny, bezpieczeństwo, daty) zawsze przechodzą przez refutera przy medium i large.
6. **Bramka kompletności** (panel i kod):
   - dla każdego pod-pytania binary „zweryfikowane claimy odpowiadają na kryterium zamknięcia”;
   - dla całości scale „kompletność odpowiedzi”;
   - Conflict-scout (LLM) wypisuje sprzeczności między claimami.

   Bramka przechodzi, gdy każde pod-pytanie ma p ≥ próg u obu backendów i nie ma nierozwiązanej sprzeczności krytycznej. W przeciwnym razie odpala się **runda domykająca**: retrievery dostają tylko luki, sprzeczności i trafienia ze świeżości. Pętlę ograniczają max rund i limit fetchy.
7. **Synteza** (jeden pisarz, raz): stały szablon. Luki, których nie domknięto, trafiają do „Otwartych kwestii”, nigdy do treści jako fakt.
8. **Kontrola artefaktu** (kod, potem jedna naprawa przez LLM):
   - sekcje kompletne, każdy `[n]` rozwiązany, linki działają, raport nie jest ucięty;
   - **spójność liczb:** wartości z jednostką w TL;DR są porównywane z tabelami;
   - dodatkowo panel binary „podsumowanie nie przeczy treści”.
9. **Follow-upy:** 3–5 pytań z nierozwiązanych luk i pytań pokrewnych, zapisanych w `state.json`. Skill pokazuje je przez AskUserQuestion. Wybrane pytania rozszerzają ten sam raport w kolejnym przebiegu, ze stanem append-only jak w ADR-0005 `researcher`.
10. **Publikacja** (skill, nie workflow): `artifact_target=claude-artifacts` (domyślnie) tworzy prywatny artefakt z tego samego HTML. `html` zostawia plik i go otwiera. Gdy MCP artefaktów jest niedostępny, skill wraca do `html` i mówi o tym użytkownikowi.

### Szablon artefaktu (domyślny, zawsze ten sam)

Sekcje w tej kolejności:
1. Odpowiedź (TL;DR z liczbami)
2. Tabela decyzyjna lub porównawcza (gdy pytanie porównuje)
3. Ustalenia per pod-pytanie z `[n]`
4. Sprzeczności i jak je rozstrzygnięto
5. Otwarte kwestie
6. Follow-upy
7. Źródła z datą dostępu i trust tierem
8. Pewność i metoda: rozmiar, rundy, odsetek claimów zweryfikowanych, zgodność panelu, modele per krok, koszt

Komponenty i CSS piszemy **od nowa** (`assets/report/`); z `researcher` nie bierzemy nic z warstwy wizualnej. Wygląd idzie z tokenów (kolory, typografia, odstępy, promienie), więc ten sam szablon przyjmuje design repo albo nasz domyślny. Wykresy i diagramy opisuje osobna sekcja niżej.

### Polecenie `/deep-research:setup`

Jednorazowe (i powtarzalne) ustawienie pluginu dla repo:
- **Design:** (wzorzec: `/emil-design-system-setup`) szuka `DESIGN.md` (root, `docs/`) i plików tokenów, które ten wskazuje (np. `brand/tokens.css`). Z nich wyciąga kolory, typografię, odstępy i motyw jasny/ciemny do `tokens.css` raportu. Bez `DESIGN.md` wchodzi nasz domyślny układ.
- **Wyszukiwanie:** wykrywa dostępne narzędzia (firecrawl, Exa, Tavily, context7, WebSearch/WebFetch, inne MCP z search/fetch), pyta przez AskUserQuestion, których używać i w jakiej kolejności fallbacku.
- **Wykresy/diagramy:** wykrywa zainstalowane skille (diagram-design, archify, fireworks-tech-graph) i pozwala wybrać jeden; brak = OOTB.
- Zapis: `.claude/deep-research.json` w repo (design + narzędzia + skill wykresów). Workflow czyta go na starcie; brak pliku = domyślne wartości i jedna linia w raporcie, że `setup` nie był uruchomiony. Czy plugin ma własny katalog danych na ustawienia globalne, sprawdza krok 0.

### Wykresy i diagramy

- **Wykresy** (dane liczbowe: ceny, limity, trendy) i **diagramy** (procesy, architektura) to osobne ścieżki. Pisarz oznacza w raporcie miejsca `chart`/`diagram` ze strukturalnymi danymi z claimów (tylko zweryfikowane liczby).
- **Skill wybrany w setup** renderuje je jako osadzony SVG/HTML w artefakcie.
- **OOTB, bez zależności:** własne komponenty SVG generowane w kodzie (słupki, linia, tabela porównawcza z wyróżnieniem, prosty diagram przepływu), na tokenach raportu. Muszą działać w artefakcie claude-artifacts bez zewnętrznych skryptów.
- Do przeanalizowania w kroku 6 (co wziąć jako wzorzec OOTB albo zalecany skill):
  - [diagram-design](https://github.com/cathrynlavery/diagram-design): 54 typy, jeden plik HTML + SVG, onboarding marki z palety strony (zbieżne z naszym `setup`); jest już w cache pluginów.
  - [archify](https://tt-a1i.github.io/archify/): interaktywne, walidowane diagramy architektury/sekwencji i „explainery” z przypisami; najbliższe formie raportu z cytatami.
  - [fireworks-tech-graph](https://yizhiyanhua-ai.github.io/fireworks-tech-graph/): SVG z JSON i walidacją kolizji, ale wymaga Pythona i renderera do PNG (u nas brakowało CairoSVG).

### Panel decyzyjny (mod w pluginie)

- `hooks/decision.ts` i `hooks/providers/{typesafe,gemini,index}.ts` to **identyczne kopie** z innych pluginów (md5 `8517bf56…` w sześciu pluginach). Nie wolno ich forkować.
- `hooks/register.ts` rejestruje narzędzie `research_judge`. Przyjmuje `{kind: size|support|coverage|completeness|consistency, input, items[]}` i zwraca `p`/`choice` od każdego backendu, werdykt panelu (`agree|disagree|band`) oraz koszt. Każda para trafia do `~/.cache/deep-research/compare.jsonl`, bez treści stron.
- **Progi osobne dla każdego backendu** (z memory: Gemini 2 czyta kryteria dosłownie i potrzebuje własnych progów). Na start 0,5 z pasmem ±0,15, potem kalibracja na zbiorze dev.
- **Fallback:**
  - jeden klucz → panel jednoosobowy z szerszym pasmem;
  - brak kluczy → tylko refutery LLM, a w „Pewność i metoda” pojawia się „bez panelu”.
- **Jedno wywołanie = jeden claim.** Każde zapytanie do panelu niesie jeden claim, jego span z okolicą i pytania tylko o ten claim (support, krytyczność). Nie grupujemy claimów: mieszany kontekst pogarsza odpowiedzi. Liczba wywołań rośnie liniowo, co akceptujemy; ograniczamy tylko współbieżność (pula w modzie) i raportujemy koszt. Przy pojedynczym claimie limit 262k tokenów Gemini nie występuje w praktyce; kod obcina okolicę spanu, gdyby strona była gigantyczna.

### Narzędzia i ryzyko

| Narzędzie | Ryzyko | Uwagi |
|---|---|---|
| firecrawl search/scrape, WebSearch/WebFetch | niskie (odczyt, treść niezaufana) | treść stron to dane; prompty retrieverów mówią to wprost |
| `research_judge` (TypeSafe, Gemini) | średnie (koszt, wysyła fragmenty stron na zewnątrz) | wysyła tylko publiczne treści i pytanie; klucze z userConfig lub env |
| Write w `./research/<slug>/` | niskie | tylko własny folder |
| claude-artifacts publish | średnie (wychodzi poza maszynę, prywatne) | wywołuje skill po zakończeniu; konfigurowalne |

Trifecta nie występuje. Pytanie użytkownika może być prywatne, więc README ostrzega, że trafia do wyszukiwarek i decision modeli.

### Modele per krok

Każdy `agent()` w workflow ma jawnie ustawione `model` i `effort` (wzór `plugins/fd3/workflows/implement-run.js`), nigdy domyślnie model rodzica. Startowy przydział (do potwierdzenia evalem, krok 9):

| Krok | Start | Uzasadnienie |
|---|---|---|
| plan / lista pokrycia | sonnet | struktura, mało tekstu |
| retrievery | sonnet (sweep: haiku) | dużo wywołań; ekstrakcja spanów |
| refuter | sonnet | osąd na jednym claimie |
| conflict-scout | sonnet | porównanie claimów |
| synteza (pisarz) | opus | najcięższa praca, raz na przebieg |
| naprawa artefaktu, follow-upy | haiku | mechaniczne / krótkie |

Rozmiar i oceny claimów robi panel decyzyjny, nie LLM. Model każdego kroku jest stałą w jednym miejscu workflow, więc sweep w evalu podmienia go bez zmian w kodzie kroków.

### userConfig

`artifact_target` (`claude-artifacts`|`html`, domyślnie `claude-artifacts`), `typesafe_api_key`, `gemini_api_key` (wzór dev-kit). Ustawienia `options` wymagają Claude Code ≥ 2.1.271. Niewypełnione wartości zostają w skillu dosłowne, więc skill musi mieć fallback.

### Odrzucone

- Rozbudowa `researcher`: decyzja właściciela.
- Pojedynczy agent: limit kontekstu przy large i brak równoległości.
- Gotowe `/deep-research` i Parallel API: brak kontroli nad bramkami i źródłami, a Parallel to dodatkowy płatny serwis.
- Stałe drzewo breadth×depth jak w GPT Researcher: nie reaguje na luki.
- Tylko weryfikacja przez LLM, bez panelu: droższa, a panel daje skalibrowane p do progów.

## Realizacja: /goal i orkiestracja subagentów

Plan jest duży, więc główny kontekst tylko **orkiestruje**: rozdziela kroki na subagentów, czyta ich krótkie podsumowania (≤ 15 linii), odhacza checkboxy w tym pliku i robi commity (jeden krok = jeden commit). Kodu, stron i danych evalowych nie czyta w całości. Stan postępu żyje w checkboxach, więc po kompakcji albo wznowieniu sesji wiadomo, gdzie jesteśmy.

### /goal

Realizację uruchamiamy w auto mode warunkiem (≤ 4000 znaków, ewaluator czyta tylko transkrypt, więc dowody muszą w nim paść):

```
/goal Wszystkie kroki 0–11 w .ai/plans/<ten plik>.md są odhaczone [x] albo mają jednolinijkowy powód pominięcia;
`node scripts/verify-plugins.mjs`, `claude plugin validate plugins/deep-research` i `claude plugin test plugins/deep-research`
kończą się kodem 0 (wynik pokazany w transkrypcie); raport kamienia milowego (krok 10) z CI, kosztem i czasem jest pokazany;
nic nie jest wypchnięte ani wydane; po 60 turach zatrzymaj się i podsumuj stan.
```

Żeby goal nie stanął na pytaniu do właściciela, decyzje, które nie blokują innych kroków (potwierdzenie trybów błędów, przegląd etykiet, wybór skilla wykresów), idą do **Plannotator Inbox**. Realizacja przechodzi wtedy do kolejnego niezależnego kroku i wraca po odpowiedzi. Blokujący bez alternatywy jest tylko brak kluczy decision-modeli; o nie pyta AskUserQuestion.

### Kto robi który krok

Modele: **Fable** (`claude-fable-5-2`, `Agent({model: 'fable'})`) i **Astra** (rodzina GPT przez Collegium: `collegium_run`, harness `omp`, `openai-codex/gpt-6.3-astra`; README collegium 0.2.0 wymienia `gpt-6.2-astra`, więc dokładny id sprawdzić przy pierwszym uruchomieniu) dostają najtrudniejsze kroki. Collegium działa read-only (analiza, review, etykiety); pliki piszą subagenci Claude w rozłącznych katalogach tego worktree, bez dodatkowych worktree.

| Krok | Wykonawca | Model | Dlaczego |
|---|---|---|---|
| 0. spike mod ↔ workflow | claude-code-guide + general-purpose (test) | sonnet | docs i mały eksperyment |
| 1. zbiór evalowy, fact-sheety | 3–4 subagentów równolegle, po domenie | sonnet (fact-sheety: opus) | dużo niezależnego researchu |
| 1. etykiety ~100 claimów | panel: Fable + Astra (Collegium) niezależnie; spory rozstrzyga Fable, próbka do właściciela przez Inbox | Fable, Astra | różne rodziny modeli, mniejszy wspólny bias |
| 2. mod `research_judge` | general-purpose | sonnet | kopia + rejestracja wg wzoru pr-proof |
| 3. workflow (projekt + kod) | general-purpose | **Fable** | najtrudniejsza część: bramki, pętla, stan |
| 3. review workflow | Astra (Collegium, read-only) + agent-engineer:agent-reviewer | Astra, opus | niezależny przegląd innej rodziny |
| 4. skill `research` | general-purpose | sonnet | wzór `plugins/researcher/skills/research/SKILL.md` |
| 5. design artefaktu | general-purpose ze skillami `emil-*` (prototyp, potem review w osobnym subagencie) | opus | jakość wizualna |
| 6. analiza 3 skilli wykresów | 3 subagentów równolegle (po skillu) + 1 porównanie | sonnet, porównanie opus | niezależne odczyty, jeden pisarz |
| 7. `/deep-research:setup` | general-purpose | sonnet | mechaniczne wykrywanie |
| 8. kalibracja progów | agent-engineer:eval-engineer | opus | statystyka, splity |
| 9. sweep modeli per krok | agent-engineer:eval-engineer, przebiegi na kontach evalowych | sonnet (analiza: opus) | dużo przebiegów |
| 10. kamień milowy | eval-engineer + trace-analyst | opus | interpretacja wyników |
| 11. docs, opis, ADR | general-purpose + skille compound-writing | sonnet | tekst według zasad repo |

### Fale równoległości

1. **Fala A** (niezależne): kroki 0, 1, 5, 6.
2. **Fala B** (po 0): kroki 2, 7.
3. **Fala C** (po 2 i 5): kroki 3, 4; review kroku 3 przez Astrę przed commitem.
4. **Fala D** (po 1 i 3): kroki 8, 9, 10.
5. **Fala E**: krok 11.

Subagenci dostają w briefie: ścieżkę tego planu i numer kroku, pliki do przeczytania, katalog, w którym wolno pisać, warunek „gotowe” i format podsumowania. Evale i przebiegi `claude -p` idą wyłącznie na tokenach kont evalowych według reguł z CLAUDE.md, nigdy na koncie sesji.

## Kroki

- [x] 0. Spike (przed kodem). Wynik: ADR 0001 — `agent()` nie ma opcji tools; panel woła plugin-agent `judge-caller` (haiku, tylko `research_judge`) ze `schema`; skrypt workflow nie ma dostępu do narzędzi; `${CLAUDE_PLUGIN_DATA}` na ustawienia globalne. Sprawdzić w docs Claude Code (llms.txt, scrape do scratchpadu) i małym testem:
  - czy agent w Dynamic Workflow może wywołać narzędzie z moda pluginu;
  - czy skrypt workflow ma bezpośredni dostęp do narzędzi.

  Jeśli żadne nie działa, panel wywołuje mały agent haiku, który robi tylko tool call. Wynik zapisać jako ADR.
- [x] 1. Eval przed implementacją (gotowe: 24 pytania + 23 fact-sheety, `grade.mjs` + sędziowie, 216 etykiet Fable+Astra (zgodność 207/216, 11 rozstrzygniętych); sędzia sonnet na TEST: TNR 0,947, TPR 0,614 ogółem / 0,896 na claimach pokrytych fact-sheetem — przyjęta metryka: trafność na claimach sprawdzalnych, „unverifiable” raportowane osobno; dane w R2):
  - `plugins/deep-research/evals/` dostaje zbiór 20–30 pytań: ok. 8 small, 12 medium, 8 large, z różnych domen. Na każde pytanie fact-sheet i checklista kryteriów; pytanie o runnery jest pierwszym przypadkiem;
  - dane trzymamy w R2 przez `eval-data.json`;
  - kod: metryki z `quality-eval/code-metrics.json` przenieść do skryptu `evals/grade.mjs`;
  - judge claimów z rubryki `quality-eval/grades/*.md`;
  - oznaczyć ok. 100 claimów ręcznie lub panelem modeli (wzór z memory: różne modele przez Collegium, spory rozstrzyga Fable), żeby zwalidować judge (TPR/TNR ≥ 0,9).
- [x] 2. Mod `research_judge`: (gotowe: `hooks/panel.ts` + register, `agents/judge-caller.md`, userConfig, 21 testów; koszt per backend niedostępny z providerów, zwracamy `input_chars`; wywołanie przez judge-caller nieprzetestowane na żywo) skopiować decision i providers, dodać register i compare log, napisać testy (`claude plugin test`).
- [x] 3. Workflow (gotowe: workflow + skrypty + 8 typów agentów, 212 testów; przegląd Astra + agent-reviewer, poprawione H1–H5 i medium; rezydualne: retriever ma Bash/Write — ograniczenie „tylko node scripts” jest w prompcie, bo `tools:` nie wspiera specyfikatora; dispatch agentType niezweryfikowany na żywo):
  - stałe per rozmiar, plan, retrieval ze spanami, weryfikacja (kod, panel, refuter), bramka, runda domykająca, synteza, kontrola artefaktu, `state.json`;
  - testy workflow na wzór `plugins/fd3/tests/workflows/harness.mjs`.
- [x] 4. Skill `skills/research/SKILL.md` (gotowe; publikacja claude-artifacts z fallbackiem na html, follow-upy przez AskUserQuestion w 2 pytaniach po ≤4 opcje): brief, start workflow, publikacja według `artifact_target`, checkpoint follow-upów, rozszerzanie raportu.
- [x] 5. Design artefaktu od zera (gotowe: `assets/report/` tokens/report.css/template/sample, review emil „Ship with nits”; renderer prototypu przekazany do kroku 3): `/emil-prototype` na prototyp, `/emil-design-system-setup`, `/emil-typography`, `/emil-color` i `/emil-component-design` na tokeny i komponenty, potem `/emil-ui-review`, `/emil-unslop-design`, `/emil-touch-and-accessibility` i `/emil-ui-polish` na przegląd (z kontrolą w Chrome). Komponenty: TL;DR, tabela decyzyjna, ustalenia z `[n]`, sprzeczności, otwarte kwestie, follow-upy, źródła, pewność i metoda, callouty, motyw jasny/ciemny, wydruk. Wynik: `assets/report/` (szablon + `tokens.css` domyślne) i kontrola spójności liczb.
- [x] 6. Wykresy i diagramy (gotowe: ADR 0002, `scripts/figures/` z 5 typami, sanitizer i adapterem, 58 testów; skill z setup rysuje tylko diagramy `flow`, wykresy liczbowe zawsze OOTB — żaden z 3 skilli nie rysuje skali z danych): analiza trzech skilli (diagram-design, archify, fireworks-tech-graph) na tych samych danych z pytania o runnery; komponenty OOTB w SVG; adapter wywołujący skill wybrany w setup. Wynik analizy jako ADR.
- [x] 7. `/deep-research:setup` (gotowe: skill + `scripts/setup/extract-tokens.mjs`, 16 testów; config trzyma `design.override_css_path`, skale size/space zostają domyślne): wykrycie `DESIGN.md` i tokenów → `tokens.css`, wykrycie i wybór narzędzi wyszukiwania oraz skilla wykresów, zapis `.claude/deep-research.json`. Test: to repo (`docs/DESIGN.md` + `brand/tokens.css`) i repo bez DESIGN.md.
- [x] 8. Kalibracja progów panelu (gotowe: support akceptuje przy Jev ≥ 0,35 / Gemini ≥ 0,10, bez auto-odrzucania; TEST: panel rozstrzyga 26,9% claimów z trafnością 0,966 — cel ≤ 40% do refuterów niespełniony, potrzebne etykiety „span ⇒ claim”; Jev przypięty do 1.16 przez `typesafe_model`, Gemini zostaje na decision-1 do czasu migracji wspólnych providerów (PR #99)) (osobno dla każdego backendu) na dev split, a sprawdzenie na holdout, użytym raz.
- [ ] 9. (pominięty na żywo: runner `evals/sweep.mjs` + `evals/model-matrix.json` gotowe i przetestowane, skill przekazuje `models`; sam sweep to ~84 przebiegi / ~592 USD / ~20 h — ponad dzisiejsze limity kont evalowych, do uruchomienia jako follow-up) Dobór modeli per krok: sweep od najmocniejszego w dół (najpierw effort, potem model) na zbiorze evalowym; krok dostaje tańszy model tylko, gdy jakość mieści się w szumie (CI). Konfiguracja sweepu zostaje w `evals/` (`model-matrix.json`) i każde wydanie raportuje jakość, koszt i czas per krok, żeby porównywać kolejne wersje.
- [x] 10. Pierwszy kamień milowy (częściowo: 2× medium na runnerach z panelem — 18,8/17,8 min, $9,38/$10,75, kryteria 6/10, 0/19 claimów sprzecznych (CI 0,83–1,00), 0 martwych linków; r03, wariant bez panelu i przypadki small/large pominięte — wszystkie tokeny evalowe na limicie dziennym, komendy w `evals/local/milestone/RUNS.md`; defekty D1–D5, G1 w `report.md`): medium na pytaniu o runnery, potem cały zbiór, k=3 przebiegi na każdy rozmiar.
  - Raport: kryteria sukcesu z CI, koszt, czas i zgodność panelu.
  - Porównanie z czterema przebiegami referencyjnymi oraz wariantem bez panelu (same refutery), żeby zmierzyć, co daje panel.
- [x] 11. Dokumentacja i rejestracja (gotowe: README z wynikami kamienia milowego, CHANGELOG, marketplace, strony docs EN/PL + katalog, ADR 0003–0005, CI `deep-research-tests.yml`):
  - README, CHANGELOG, plugin.json (dependencies: brak), wpis w `marketplace.json`, z opisem przez cw-scribe, cw-reader i cw-ai-check;
  - strona `docs/src/content/docs/plugins/` i jej polska wersja `pl/`;
  - ADR-y: panel decyzyjny, progi rozmiaru, szablon artefaktu.

## Weryfikacja

- `node scripts/verify-plugins.mjs`, `claude plugin validate plugins/deep-research`, `claude plugin test plugins/deep-research`, ShellCheck dla skryptów.
- Eval end-to-end: `scripts/run-evals.sh deep-research [pattern] --trials 3` na koncie evalowym, z komendą zapisaną w `RUNS.md`. Tabela wyników jak w `quality-eval/summary.json`, z kosztem i czasem.
- Ręcznie: `/deep-research:research "<pytanie o runnery>"`:
  - artefakt na claude.ai oraz `artifact_target=html`;
  - wybór follow-upu, który rozszerza ten sam raport;
  - przebieg bez kluczy decision-modeli pokazuje „bez panelu”.
- Bez tracingu w repo nie da się wykazać, że zmiana coś poprawiła. Wnioski opierają się wyłącznie na evalu z kroku 10.

## Otwarte kwestie

- Wynik spike'a z kroku 0 może zmienić sposób wywoływania panelu.
- Skille Emila są zainstalowane w `.claude/skills/emil-*` tego worktree jako nieśledzone pliki. Nie commitujemy ich; w innym checkoutcie trzeba je zainstalować ponownie.
- Progi czasu i kosztu są propozycją, do potwierdzenia po pierwszych przebiegach.
- Czy `researcher` zostaje oznaczony jako deprecated po wydaniu `deep-research`? Decyzja po kroku 10.
