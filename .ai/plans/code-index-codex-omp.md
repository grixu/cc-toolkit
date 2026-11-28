# code-index: Codex i oh-my-pi (omp) obok Claude Code

## Cel

`setup` ma podłączać zvec-grep do repozytorium dla każdego z trzech hostów: Claude Code, Codex
CLI (0.172) i omp (18.2). Musi też dać się uruchomić z każdego z nich. Nie zmienia się to, co
wspólne: `scan.sh`, `index-guard.sh`, `.zgignore`, indeks w `.zvec-grep/`, wybór modelu i grafu.
Każdy host ma za to inne okablowanie (gdzie leży serwer MCP i reguły) i inną mechanikę
uruchomienia (pytania, praca w tle, sandbox, ścieżki).

## Fakty, na których stoi plan

Źródła: dokumentacja i kod Codex `rust-v0.172.0` oraz omp `v18.2.1`, a do tego próby wykonane
lokalnie.

| | Claude Code | Codex | omp |
|---|---|---|---|
| MCP dla jednego projektu | `~/.claude.json`, scope local, klucz to ścieżka main checkoutu | `<checkout>/.codex/config.toml`, `[mcp_servers.zvec_grep]`; projekt musi być *trusted*; `codex mcp add` pisze tylko globalnie | `<checkout>/.omp/mcp.json` (`{"mcpServers":…}`); local scope z CC nie jest czytany |
| Reguły lokalne, poza gitem | `CLAUDE.local.md` | brak wariantu local; `AGENTS.override.md` **zastępuje** `AGENTS.md` | brak `CLAUDE.local.md`; `.omp/rules/*.md` (`alwaysApply`); `.omp/AGENTS.md` może przesłonić `AGENTS.md`/`CLAUDE.md` z tego samego poziomu |
| Worktree | config z main checkoutu działa we wszystkich worktree | config z **danego** worktree; trust main checkoutu obejmuje worktree | worktree to osobny projekt, config z **danego** worktree |
| Ścieżka pluginu w skillu | `${CLAUDE_PLUGIN_ROOT}` podstawiane | brak podstawień; ścieżka do SKILL.md jest znana | brak podstawień; doklejane `[Skill directory: …]` i `User: <args>`; `skill://` w bash |
| Pytania | AskUserQuestion | `request_user_input` albo czat (wzorzec z `code-review/codex/host.md`) | narzędzie `ask` |
| Build w tle | `run_in_background` + powiadomienie | unified exec + polling `write_stdin`, bez powiadomienia | bash `async: true`, wynik dostarczany sam |
| GPU / sandbox | bez ograniczeń | `workspace-write` **blokuje Metal** (sprawdzone próbą) oraz zapis do `.codex/` i `.git/` → potrzebna eskalacja | brak sandboxa, są tryby zatwierdzania |
| Instalacja | marketplace | `.codex-plugin/plugin.json` + adaptery `codex/skills/` (wzorzec code-review) | `omp plugin install code-index@cc-toolkit` czyta `.claude-plugin/marketplace.json` |

## Decyzje projektowe

1. **Okablowanie to pliki, więc każdy host może okablować każdy host.** Setup pyta, które hosty
   podłączyć (multi-select). Domyślnie zaznaczone są te, których CLI jest zainstalowane
   (`command -v claude codex omp`). Jeden przebieg z Claude Code może więc przygotować repo
   także pod Codex i omp. Mechanika uruchomienia zależy tylko od hosta, w którym skill działa.
2. **Jeden kanoniczny skill, opisy hostów w referencjach.** `skills/setup/SKILL.md` zostaje
   neutralny wobec hostów. Krok 4 („Write the configuration”) odsyła do
   `references/hosts/<host>.md`: plik i format MCP, miejsce reguł, który checkout, wpisy do
   `info/exclude`, odczyt stanu, lista plików do skopiowania do worktree. Treść reguł jest
   jedna, w `references/rules.md`, i trafia do każdego hosta.
3. **Codex: adapter jak w code-review.** `codex/host.md` mapuje mechanizmy CC na Codex, a
   `codex/skills/setup/SKILL.md` wczytuje host.md i wykonuje kanoniczne body. Treść specyficzna
   dla code-index w host.md: build i zapisy do `.codex/` i `.git/info/exclude` idą z eskalacją
   sandboxa; build działa jako sesja unified exec z pollingiem, a na życzenie użytkownik dostaje
   komendę do uruchomienia u siebie w terminalu.
4. **omp: bez adaptera.** omp czyta skill CC wprost. Na górze SKILL.md jest jedno zdanie: jeśli
   `${CLAUDE_PLUGIN_ROOT}` widać dosłownie, skill działa pod omp i trzeba przeczytać
   `references/omp-runtime.md`. Ten plik mapuje: root pluginu = dwa katalogi nad
   `[Skill directory]`, `$ARGUMENTS` = tekst po `User:`, `AskUserQuestion` → `ask`,
   `run_in_background` → bash `async: true`.
5. **Reguły dla omp jako sekcja w `.omp/RULES.md`, nie w `.omp/AGENTS.md`.** `.omp/AGENTS.md`
   mogłoby przesłonić commitowany `AGENTS.md` lub `CLAUDE.md` repozytorium. Zmiana po teście
   ręcznym: pierwotnie `.omp/rules/code-index.md`, ale omp pomija reguły ignorowane przez git.
6. **Reguły dla Codex: do sprawdzenia próbą (krok 0).** Kandydat to `developer_instructions` w
   projektowym `.codex/config.toml`. `AGENTS.override.md` odpada, bo wypiera `AGENTS.md`
   repozytorium. Jeśli próba wyjdzie źle, Codex dostaje tylko serwer MCP, a setup mówi, że reguł
   (m.in. „build tylko przez guard”) Codex nie zobaczy.
7. **Worktree pod Codex i omp.** Setup okablowuje main checkout, a gdy sesja działa w
   worktree, także bieżący checkout. Sekcja Worktrees wymienia pliki do skopiowania dla każdego
   hosta. `.git/info/exclude` jest wspólny dla wszystkich worktree, więc wystarczy jeden wpis.
8. **Bez zapisu do globalnej konfiguracji, jak dziś.** Brak trustu w Codex (`projects."<root>"`
   w `~/.codex/config.toml`) setup tylko zgłasza i podaje krok dla użytkownika. Gdy
   `.codex/config.toml` lub `.omp/mcp.json` jest już śledzony przez git, setup nie dopisuje tam
   serwera bez pytania. Do `info/exclude` trafiają konkretne pliki, nie całe katalogi `.codex/` i
   `.omp/`.

## Kroki

- [x] **0. Próby rozstrzygające** (Codex w repo-zabawce z małym indeksem, omp tak samo); wyniki
  dopisać do tego planu:
  - [x] Codex: czy `developer_instructions` w projektowym `.codex/config.toml` trafia do
    modelu. Wynik: klucz działa (sprawdzone przez `-c`, z tą samą treścią). Warstwy projektu nie
    sprawdziłem na żywo, bo wymaga trustu zapisywanego globalnie; dokumentacja go nie wyklucza.
  - [x] Codex: czy `omit_tools_from = ["deferred"]` wystawia narzędzia `zvec_grep_*` od razu.
    Wynik: tak; bez klucza narzędzia są tylko za tool search. Dodatkowo bez
    `default_tools_approval_mode = "approve"` każde wywołanie wymaga zgody, a `codex exec` je
    odrzuca, więc klucz trafił do konfiguracji.
  - [x] Codex: czy serwer MCP `zg` działa poza sandboxem. Wynik: tak, wyszukiwanie spod
    `-s read-only` zwróciło `src/math.ts`.
  - [x] Codex: czy `index-guard.sh` uruchomiony z eskalacją widzi GPU. Wynik: tak. Eskalację
    zastąpiła reguła `prefix_rule(..., decision = "allow")` w izolowanym `CODEX_HOME`, która
    według dokumentacji uruchamia komendę poza sandboxem bez pytania. `codex exec -s
    workspace-write` z tą regułą: próba Metal widzi `Apple M4 Pro`, a build `embeddinggemma`
    z `--device metal` kończy się kodem 0, log zg podaje `GPU name: MTL0 (Apple M4 Pro)` i nie
    ma w nim przejścia na CPU.
  - [x] omp: czy reguła z `alwaysApply: true` się ładuje. Wynik poprawiony testem ręcznym: omp
    18.2 szuka reguł globem z `gitignore: true` (`discovery/helpers.ts`), więc pomija plik
    reguły wpisany do `.git/info/exclude`; nazwa pliku nie ma znaczenia (wcześniejszy wniosek o
    przesłanianiu `zvec-grep.md` był błędny). `.omp/RULES.md` ładuje się także ignorowany, więc
    reguły idą tam. `.omp/` jest czytane tylko z cwd (kod `builtin.ts`), co opisują docs.
  - [x] omp: czy narzędzia MCP działają bez `tools.xdevInlineDevices`. Wynik: tak, `omp -p`
    wywołał wyszukiwanie i zwrócił `src/math.ts`; `.omp/config.yml` niepotrzebny.
  - [x] omp: instalacja z marketplace. Wynik (izolowany `PI_CONFIG_DIR`): `omp plugin
    marketplace add <repo>` i `omp plugin install code-index@cc-toolkit` działają, `omp -p`
    przeszedł setup do końca i zbudował indeks. Uwaga: `PI_CONFIG_DIR` zmienia też nazwę
    katalogu projektu (`.omp-…/`), więc test wyszukiwania szedł na zwykłej konfiguracji.
    Domyślny model omp (MiniMax M3.1 Flash) bez dodatkowej linijki w regule wybierał `find`
    lub `grep` w 6 z 6 prób; z linijką o `find` i wywołaniu z `eval` `zvec_grep_search` szło
    w 3 z 8. Narzędzia MCP omp woła tylko z komórek `eval`; `tools.xdevInlineDevices` w
    projektowym `.omp/config.yml` nic nie zmienił.
  - [x] omp na dużym repo i mocniejszym modelu (omp 19.2.1, klon cc-toolkit, 1136 plików,
    indeks potion, `.omp/RULES.md` z linijką o `eval`; 3 pytania × 2 próby). MiniMax M3.1
    Flash zaczął od `zvec_grep_search` w 2 z 12 prób (6 równoległych przerwał limit 429,
    więc powtórzone po kolei), GPT-5.3 Codex przez OpenRouter w 4 z 6; w pozostałych 2
    od razu czytał plik nazwany w `CLAUDE.md` repo. Wszystkie dokończone odpowiedzi były
    trafne. Pytania nie są czyste: odpowiedź na każde pada w `CLAUDE.md` albo w samej
    regule, co osłabia potrzebę wyszukiwania. Wniosek: reguła działa na mocniejszym modelu,
    domyślny model omp w większości ją pomija; treści nie zmieniam.
  - [x] Codex: adapter `$code-index:setup` (izolowany `CODEX_HOME`, `--trust`). Wynik: setup
    wczytał `codex/host.md` i `references/hosts/codex.md`, zapisał `.codex/config.toml`,
    zbudował indeks; nowa sesja w `workspace-write` wczytała projektowy config bez `-c` i
    wywołała `zvec_grep_search` bez prośby o zgodę.
- [x] **1. `references/rules.md`**: treść sekcji „Code exploration (zvec-grep)” przeniesiona z
  SKILL.md, z warunkowymi zdaniami (graf, `.vue`/`.svelte`) bez zmian.
- [x] **2. `references/hosts/claude-code.md`**: obecny krok 4.3–4.4, odczyt stanu
  (`claude mcp get`), uzasadnienie main checkoutu. Dodane: `CLAUDE.local.md` trzeba kopiować do
  worktree, bo serwer działa wszędzie, a plik nie.
- [x] **3. `references/hosts/codex.md`**: blok TOML (`command`, `args`, `env` z
  `ZVEC_GREP_EMBEDDING` / `ZG_INDEX_ARGS`, `omit_tools_from` zależnie od wyniku kroku 0),
  scalanie z istniejącym `.codex/config.toml`, sprawdzenie trustu, reguły zależnie od kroku 0,
  wpisy do exclude, pliki do skopiowania do worktree. Zmiana: trustu nie sprawdzam w
  `~/.codex/config.toml` (globalny plik może mieć sekrety); skill mówi tylko, żeby zaufać
  projektowi. Kolizję z globalnym `developer_instructions` wykrywa `grep -c`.
- [x] **4. `references/hosts/omp.md`**: `.omp/mcp.json`, sekcja reguł w `.omp/RULES.md`, wpisy
  do exclude, worktree. Zmiana: bez `.omp/config.yml` (krok 0); `RULES.md` zamiast
  `.omp/rules/code-index.md` (test ręczny).
- [x] **5. `skills/setup/SKILL.md`**:
  - krok 1: wykrycie hostów i odczyt stanu z ich plików;
  - krok 3: pytanie o hosty dołączone do jednej propozycji;
  - krok 4: pętla po wybranych hostach według ich referencji;
  - sekcja Worktrees per host;
  - zdanie o omp na górze;
  - `allowed-tools`: `Bash(command -v *)`, `Bash(git ls-files *)`, `Bash(grep -c *)`.
  - Nałożone na `f8ebea73` (urządzenie i `ZVEC_GREP_DEVICE`), który wszedł na gałąź w trakcie.
- [x] **6. `references/omp-runtime.md`**: mapowanie mechanizmów z decyzji 4.
- [x] **7. Codex: `.codex-plugin/plugin.json`** (pola z `MANIFEST_KEYS` identyczne z
  `.claude-plugin`, `skills: ./codex/skills/`, `interface`), `codex/host.md` (wspólny rdzeń z
  code-review plus eskalacja i polling buildu), `codex/skills/setup/SKILL.md`,
  `codex/skills/setup/agents/openai.yaml` (`allow_implicit_invocation: false`, odpowiednik
  `disable-model-invocation`).
- [x] **8. Dokumentacja**:
  - README pluginu: instalacja w Codex i omp, tabela „What it writes” per host, ograniczenia
    Codex (eskalacja, brak powiadomienia o końcu buildu, reguły);
  - root README: sekcja Codex przestaje mówić „Only code-review ships Codex adapters”, dochodzi
    sekcja omp;
  - strona pluginu na docs site;
  - `CHANGELOG.md` `[Unreleased]`.
  - Opis w `plugin.json` zostaje, bo dalej jest prawdziwy. Jeśli w trakcie okaże się, że trzeba
    go zmienić, przechodzi przez cw-scribe, cw-reader i cw-ai-check.
- [x] **9. Weryfikacja**: `node scripts/verify-plugins.mjs`, `claude plugin validate
  plugins/code-index`, `pnpm -C docs build`; ShellCheck pominięty, bo skrypty się nie zmieniły.
  Przebieg dymny: `claude -p` z `--plugin-dir` okablował wszystkie trzy hosty i zbudował
  indeks; `omp -p` i `codex exec` (z konfiguracją przez `-c`) zobaczyły reguły i zwróciły wynik
  wyszukiwania. Adaptera `$code-index:setup` w Codex nie uruchomiłem, bo wymaga instalacji
  pluginu w `~/.codex`.

## Poza zakresem

- Zmiany w `scan.sh` i `index-guard.sh`: nie zależą od hosta.
- Build na CPU lub innym GPU niż Metal.
- Evale dla code-index: plugin nie ma ich dziś i plan ich nie dodaje.
