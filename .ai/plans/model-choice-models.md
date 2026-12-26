# Wybór modelu w collegium: Jev 1.16 i Gemini Decision 2

**Status: wykonany 2026-12-26, bez kroku 6 (palety innego repozytorium i omp nie zmierzone).** Wyniki: `plugins/collegium/evals/model-choice/README.md`.

Cel: `choose()` w `plugins/collegium/hooks/choose.ts` pyta `jev-1.16.0` i `gemini-decision-2`. Zostanie na starych modelach nie jest wynikiem. Dotyczy tylko wywołań `collegium_run` bez podanego modelu albo effortu.

## Ustalenia z 2026-12-26

- **Domyślny backend właściciela to Jev 1.14.** Oba klucze są ustawione, a `auto` bierze wtedy TypeSafe. Jev nigdy nie był tu mierzony.
- **Produkcja wybiera zawsze `high`, gdy odpowiada TypeSafe.** Od 2026-12-17 były 33 wywołania bez modelu. Wynik odnaleziono dla 30: 29 wybrał TypeSafe (tier `high`, effort `high`), 1 Haiku. Dla 3 nie znaleziono wyniku.
- **Ruch to głównie jeden szablon.** Zewnętrzny recenzent z code-review to 21 z tych 33 wywołań i 39 z 40 zadań `nobody_changed` w zestawie. Ocena tych zadań daje jedną etykietę, nie 40.
- **Świeże wybory właściciela nie rozróżniają tierów.** Po 2026-12-17 model padł w 7 sesjach: 6 razy chodziło o mocne modele do paneli, analiz albo sporów, raz o ogólną zasadę. Brak konkretnego zadania z tierem `low`.
- **Palety są dwie.** Inne repozytorium właściciela ma własne `.claude/collegium.json` z inną paletą. Zestaw mierzy tylko paletę użytkownika.
- **Kształt omp nie jest mierzony.** Przy kilku dostawcach opcjami są id modeli z dopiskiem tieru. To 6 z 33 wywołań.
- **Hashe Gemini zgadzają się z produkcją:** 170/170 dla ramienia `gd1-current`. Dla Jev dowodu jeszcze nie ma.
- **Pozostałe decyzje mają przypięty model,** więc wystarczy `gemini_model` w `CHOICE_MODELS`. Wspólnego `GEMINI_MODEL` w sześciu kopiach nie ruszamy.

## Decyzje właściciela (2026-12-26)

1. Etykiety: 40 różnorodnych zadań ocenia w ciemno panel (Fable 5.2 i Astra 6.3), właściciel rozstrzyga tylko spory. 20 do strojenia i 20 na sprawdzian. Symulacja: przy 30 niezależnych etykietach przedział różnicy to ok. ±0.17–0.24, przy 20 ok. ±0.21–0.30.
2. Zewnętrzny recenzent: `medium`, a `high` dla wymagających soczewek. Szablon recenzenta nie podaje soczewki, więc zawsze ma `medium`; recenzje jednej soczewki to osobna grupa.
3. Poprzeczka, osobno dla każdego dostawcy: trafień tieru co najmniej tyle, co stary model, i nie więcej wyborów słabszych niż etykieta. Jev musi przejść w każdym z 3 przebiegów.
4. Oceniamy tier. Dla effortu raportujemy tylko zmianę rozkładu.
5. Stare modele puszczamy tylko tam, gdzie nie ma danych: Jev 1.14 (nigdy nie mierzony) i Gemini v1 na nowych zadaniach.
6. Po rundach jv1, jv2 i gd5: realizacja zatwierdzonego planu to `medium` (6 etykiet zmienionych z `high`), a Jev 1.16 może wybrać za słabo do 3 z 51.
7. Po sprawdzianie: Jev 1.16 z jv2 wpięty mimo 2 za słabych na 26 (zapisany limit: 1).

## Kroki

### A. Dane i runner
- [x] 1. (skopiowane, nie przeniesione) Przenieść odpowiedzi z `evals/.results/model-choice/` do `local/` i dodać folder do `paths` w `eval-data.json`.
- [x] 2. Runner: host podaje klucz backendu, który mierzymy. Dziś zawsze udaje TypeSafe, więc po wpięciu wariantów Gemini dostałoby brzmienie dla Jev. Model zapisywany z odpowiedzi, gdy API go zwraca (Jev; Gemini nie zwraca nazwy).
- [x] 3. Dowód hashy wobec produkcyjnego `choose()` dla obu backendów. (170/170 dla każdego, `local/equivalence.mjs`; powtórzyć po wpięciu wariantów)
- [x] 4. Zebrać zadania do ślepej oceny z uruchomień agentów bez podanego modelu: najwyżej jedno na szablon i trzy na sesję, po redakcji sekretów, wybrane przed jakimkolwiek przebiegiem. Dopisać do zestawu bez ponownego uruchamiania `build.mjs`, bo nadpisałby `palettes.json`.
- [x] 5. (właściciel rozstrzygnął 9 sporów) Panel ocenia zadania (zgodny w 33 z 40 zadań i 12 z 14 soczewek), właściciel rozstrzyga spory. Podział na strojenie i sprawdzian po sesjach. Powtarzające się przypięcia tylko w strojeniu.
- [ ] 6. (pominięte: kształty z kilkoma dostawcami i bez tierów sprawdzone tylko co do treści żądania, nie zmierzone) Dodać do zestawu drugą paletę i kształt omp, raportowane w osobnych wierszach.

### B. Linie bazowe na obecnych pytaniach (tylko dev)
- [x] 7. Jev 1.14 ×3, Jev 1.16 ×3, Gemini v1 i v2 po razie (tylko na nowych zadaniach), zawsze z jawnym `--model`. Sprawdzić status każdego wywołania. Wpis w `RUNS.md` przed startem.
- [x] 8. (tier Jev zmienia się w 3 z 26 zadań; średnia z dwóch zapytań policzona offline, właściciel jej nie wybrał) Raport: trafienia, za słabe, za mocne, „zawsze high/medium/low", recenzent osobno, udział zadań, w których tier Jev zmienia się między przebiegami, i ile trafień zależy od jednego wyboru. Częste zmiany: zmierzyć średnią z dwóch zapytań.

### C. Rundy (dev, najwyżej 3 na model, tylko gdy model nie przechodzi)
- [x] 9. (z plików research poprzednich migracji i oficjalnych docs) Research wskazówek promptowania osobno dla Jev 1.16 i Gemini v2.
- [x] 10. (Jev jv1, jv2; Gemini gd5, gd6; gd4 odrzucone przed przebiegiem) Przed rundą zapisać regułę wyboru i zostawienia. Autor jednego backendu nie czyta plików drugiego i loguje otwarte przypadki. Review przez `agent-engineer:agent-reviewer` przed każdym przebiegiem.
- [x] 11. (`hooks/choice-wording.ts`) Warianty budowane per żądanie: pytania o tier i effort mają ten sam klucz `choice`, a opcje zależą od palety.

### D. Sprawdzian i wpięcie
- [x] 12. (Gemini przeszło jednym trafieniem; Jev chybił limit w 2 z 3 przebiegów, właściciel przyjął 2 z 26) Zamrozić brzmienia, potem jeden sprawdzian na 20 odłożonych zadaniach. Wynik chybiony raportować jako chybiony i zaproponować następną zmianę.
- [x] 13. (888/888 żądań zgodnych z pomiarem, 148 testów) `CHOICE_MODELS` z `jev-1.16.0` i `gemini-decision-2`, brzmienia w kodzie, dowód hashy, testy (`claude plugin test`).
- [x] 14. (docs EN/PL nie opisują backendu; opis PR zmienić razem z pushem, bo do tego czasu jest prawdziwy) README, CHANGELOG `[Unreleased]`, docs EN/PL jeśli opisują backend. Poprawka opisu PR #99, bo twierdzi, że collegium już przeszło na v2.
- [x] 15. Świeży weryfikator liczb, lekcje w `.claude/rules/decision-models.md`, memory, `pnpm eval:data push collegium/model-choice`, `/verify`, commity chirurgiczne. Bez push gałęzi, merge i release.
