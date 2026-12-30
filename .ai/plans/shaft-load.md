# Szybsze ładowanie sceny 3D

Na telefonie scena pojawia się dziś po około 8 s (symulacja: 1,6 Mb/s, procesor 4× wolniejszy).
Pomiar pokazał, że czas zjadają trzy rzeczy wykonywane po kolei: pobranie kodu, pobranie modelu
postaci i kompilacja shaderów. Zmiany mają je nałożyć na siebie i zmniejszyć pobieranie.

Bez zmian zostają: wygląd sceny, moment pokazania pierwszego obrazu (LCP) i nieruchome obrazy
w sytuacjach, w których 3D nie działa.

## Kroki

- [x] Model postaci pobiera się równolegle z kodem, zaraz po pokazaniu pierwszego obrazu
- [x] Szyb i pierwsze piętro budują się i kompilują, zanim model postaci dotrze
- [x] Model leży w repozytorium jako `figure.glb.bin` (spakowany gzipem) i rozpakowuje się w przeglądarce, bo Cloudflare nie kompresuje plików GLB
- [x] `docs/public/_headers`: pliki z hashem w nazwie zostają w pamięci podręcznej; godzinę bez pytania, potem z odświeżeniem w tle (rok z `immutable` odrzucony: objąłby też 404 w trakcie wdrożenia)
- [x] Przyczyna zacięcia przy przewinięciu zaraz po starcie (zimne shadery, 0,5–0,85 s) usunięta w WebGPU: pierwsza klatka budowała shadery cieni i efektów już po pokazaniu sceny, a kompilacja pozostałych pięter ruszała w tej samej chwili. Teraz scena pokazuje się, gdy GPU skończy pierwszą klatkę. W WebGL2 zostają przerwy do ok. 0,7 s przy kompilacji kolejnych pięter w tle, takie same jak wcześniej
- [x] Pomiar przed i po: telefon i szybki komputer; WebGPU i WebGL2 (profil „zwykłe łącze” pominięty: leży między tymi dwoma)
- [x] Przypadki bez 3D nie pobierają plików 3D, a nieudane pobranie modelu pokazuje obrazy
- [x] Zasady w `.claude/rules/shaft.md` i komendy w `build_figure.py` zaktualizowane
- [x] `pnpm -C docs build`, `verify-plugins.mjs` i walidacja marketplace (testy pluginów pominięte: żaden plugin się nie zmienił)

## Odrzucone po pomiarze

- `preload` w `<head>`: pierwszy obraz pojawia się na telefonie 0,6 s później.
- Pokazanie hero przed kompilacją pierwszego piętra: na telefonie bez zysku, a przerwa w ruchu po starcie rośnie.
- Prostsza geometria postaci: zmienia wygląd, a daje mniej niż kompresja.
- Dodatkowa klatka rozgrzewkowa podczas pobierania modelu: bez zysku.

## Wynik (pusta pamięć podręczna, przewinięcie zaraz po pokazaniu sceny)

| Profil | Scena widoczna przed → po | Płynny ruch przed → po | Najdłuższe zacięcie przed → po |
| --- | --- | --- | --- |
| Telefon, WebGPU | 8,3 s → 6,9 s | 9,2 s → 6,9 s | 0,7 s → 0,05 s |
| Telefon, WebGL2 | 9,1 s → 7,0 s | 11,7 s → 9,8 s | 0,5 s → 0,5 s |
| Komputer, WebGPU | 2,9 s → 3,9 s | 4,0 s → 3,9 s | 0,8 s → 0,05 s |
| Komputer, WebGL2 | 4,1 s → 4,2 s | 7,1 s → 7,6 s | 0,7 s → 0,7 s |

Na komputerze z WebGPU scena pokazuje się później, bo czeka, aż GPU skończy pierwszą klatkę; wcześniej
w tym czasie stała w miejscu. Przy kolejnej wizycie pojawia się po ok. 0,3 s, tak jak dotąd.
Pierwszy obraz (LCP) na telefonie bez zmian: 1,8 s.
