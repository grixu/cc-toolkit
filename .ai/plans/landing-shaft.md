# Nowa strona główna: Szyb

Strona główna staje się jedną sceną 3D rysowaną na żywo. Ludzik zjeżdża szybem na zielonej płycie
przez pięć pięter, po jednym na każdy główny plugin, i na każdym pokazuje, co ten plugin robi.
Zaakceptowany fragment (hero i fd3) leży w `docs/src/proto/landing/`, jest prototypem i nie trafia
do commita w tej postaci.

## Zakres

- Zmienia się tylko strona główna, EN i PL razem. Podstrony, adresy i nagłówek zostają.
- Szyb zastępuje na stronie głównej hero, mapę „Cykl pracy” i karty pięciu pluginów. Mapa zostaje na
  stronach cyklu, a ilustracje liniowe na stronach pluginów.
- Tabela pluginów pomocniczych i ostatnie wydania zostają pod szybem.
- Twarz, włosy, broda i ubranie ludzika się nie zmieniają. Rekwizytem jest płytka z logo cct, nie kostka.

## Piętra

| Piętro | Co robi ludzik | Finał, który zostaje na ekranie |
| --- | --- | --- |
| Hero | macha, podrzuca płytkę, wodzi wzrokiem za kursorem albo palcem | stoi na desce z płytką |
| fd3 | dyryguje klockami, trzy wieże rosną równolegle | wieże połączone mostem, ostatnia płytka na szczycie |
| code-review | przesuwa wielką lupę po ścianie klocków, pod szkłem widać pęknięcia | wadliwe klocki wymienione, ściana równa |
| tester | zaciska klocek w imadle, obraca go i opukuje ze wszystkich stron | jedna ścianka świeci na fioletowo, reszta przeszła |
| pr-proof | rozstawia aparat, błyska fleszem, łapie wylatujące zdjęcia | zdjęcia ułożone w rząd jako dowód |
| dev-kit | prowadzi płytkę PR do bramy i czeka na zgodę człowieka | brama otwarta, płytka wsuwa się w logo cct |

## Kroki

### 1. Reguły w `docs/DESIGN.md`

- [x] Dodać reguły z sekcji „Proponowane reguły” poniżej, zanim powstanie kod.
- [x] Poprawić zapisy, z którymi nowa strona by się kłóciła: ilustracja w hero i na kartach strony
      głównej oraz pełna mapa cyklu na stronie głównej.

### 2. Kod produkcyjny z prototypu

- [x] Przenieść scenę do `docs/src/components/shaft/` i podzielić ją na moduły: szyb, ludzik, kamera,
      przewijanie, piętra. Każde piętro to osobny moduł o tym samym kształcie: rekwizyty, choreografia,
      kadr końcowy.
- [x] Zbudować sekcje z danych w `lifecycle.ts`, żeby teksty pluginów miały jedno źródło.
- [x] Zapisać generator figurki i eksport GLB w repozytorium, żeby dało się go odtworzyć.
      Kształty nadal czyta z `brand/character/build.py` w repo grixu-dev; polecenia są na początku `build_figure.py`.
- [x] Domknąć ścianę szybu na dole wysokich ekranów (prototyp pokazuje tam jej krawędź).

### 3. Cztery piętra

- [x] code-review
- [x] tester
- [x] pr-proof
- [x] dev-kit
- [x] Obejrzeć każde piętro w ruchu, w obu motywach, na komputerze i na iPhonie.

### 4. Start i wydajność

- [x] Skompilować na starcie tylko hero i pierwsze piętro, a kolejne w tle, żeby strona się nie przycinała.
      Cel: żadnego zadania powyżej 200 ms w Chrome (było do 0,5 s na WebGPU i 1,6 s na WebGL2).
      Wynik: 131 ms. Shadery cieni rozgrzewają zwykłe klatki sceny, bo three pomija je przy kompilacji.
- [x] Wczytać od razu tylko obrazek właściwego motywu i nadać mu priorytet, bo to on wyznacza LCP.
- [x] Obniżać rozdzielczość, gdy klatki trwają za długo.
- [x] Zmieścić JS i figurkę w 1 MB po kompresji. Wynik: 243 KB JS i 663 KB figurki.

### 5. Nieruchoma wersja i dostępność

- [x] Kadr końcowy każdego piętra w obu motywach. Pokazuje się przy ograniczonym ruchu, oszczędzaniu
      danych, na telefonie trzymanym poziomo i gdy 3D nie wystartuje.
- [x] Przycisk pauzy opisany w EN i PL, obsługiwany z klawiatury, zapamiętany między wizytami.
      Usunięty później na życzenie właściciela; ruch zatrzymuje tylko systemowe ograniczenie ruchu.
- [x] Sprawdzić, że cała treść jest dostępna bez JavaScriptu i dla czytnika ekranu.

### 6. Sprawdzenie i sprzątanie

- [ ] Chrome, Safari i Firefox na komputerze, iPhone i iPad na prawdziwym urządzeniu, Chrome na Androidzie.
      Sprawdzone: Chrome, Firefox 162, WebKit 27.2, iPhone i iPad w symulatorze. Zostają prawdziwe urządzenia i Android.
- [x] Kontrast tekstu na scenie w obu motywach.
- [x] `/anti-slop:anti-slop` na nowych tekstach EN i PL.
- [x] Usunąć `docs/src/proto/` i obie strony `proto/`, potem `pnpm -C docs build`.

## Proponowane reguły do `docs/DESIGN.md`

> ### Shaft scene
>
> The landing page is one live 3D scene: the figure rides the green plate down a shaft and stops at one
> floor per core plugin.
>
> - **When to use:** the landing page only. Other pages use the line illustrations.
> - **Figure:** the face, hair, beard and clothes never change; the pose and the prop do. The prop is the
>   cc-toolkit plate, never a cube.
> - **Colour:** each floor is lit in its plugin's `--line-*` colour. The green plate is the only constant.
> - **Text:** real HTML over the scene on a `--canvas` gradient, beside the figure on a wide screen and
>   below it on a narrow one. The scene never carries information the text does not.
> - **Motion:** scrolling drives the ride, and each floor plays once when he lands, 8 seconds at most.
>   He keeps moving while idle, and there is no pause button: reduced motion is the way to stop him.
> - **Still:** each floor's final frame replaces the scene under `prefers-reduced-motion`, on data saver
>   and when 3D cannot start.
>
> Correct: on tester's floor he turns a clamped block while the text names the skill that does it.
> Incorrect: a second 3D scene on a plugin page. It competes with the documentation the reader came for.

## Świadome decyzje

- Ludzik rusza się w hero cały czas. Zastępuje to wcześniejszą zasadę „krótkie wejście raz na sesję”.
- 3D działa także na dotyku. Zastępuje to wcześniejszą zasadę „na dotyku nieruchomo”.
- Na stronie głównej nie ma już mapy cyklu. Kolejność etapów pokazuje kolejność pięter.
