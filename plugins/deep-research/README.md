# Deep Research

Deep Research answers a research question with a cited, checked report. It plans what the answer must cover, reads the web in parallel, checks every claim against the text it came from, closes the gaps it finds, and writes the report once. The result is one self-contained HTML page, published as a private Claude artifact or saved as a file.

It is separate from Claude Code's built-in `/deep-research` and from this marketplace's `researcher` plugin.

## Install

Add the `cc-toolkit` marketplace once, then install the plugin:

```
/plugin marketplace add grixu/cc-toolkit
/plugin install deep-research@cc-toolkit
```

Requirements:

- Dynamic workflows. Without the `Workflow` tool, `/deep-research:research` stops and tells you to enable them in `/config`.
- A web search and page-fetch tool: the firecrawl MCP server, or `WebSearch` and `WebFetch`. Exa, Tavily and context7 servers work too.
- Claude Code 2.1.271 or later, for the plugin's settings dialog.
- Optional, for the decision panel: a TypeSafe key, a Gemini key, or both. Without one, claims are checked by code and by refuter agents only.

## Usage

### `/deep-research:setup`

Run it once per repository; it is safe to run again. It asks before it decides anything:

- **Design.** Reads your `DESIGN.md` and the token files it names, and maps colours and fonts onto the report. Without a `DESIGN.md`, the report keeps its own look.
- **Search tools.** Lists the search and fetch tools this session has and lets you choose their order. The next tool is tried when the first one errors or returns nothing.
- **Diagrams.** Lets you pick an installed diagram skill (`diagram-design`, `archify` or `fireworks-tech-graph`) for flow diagrams. Charts and comparison tables always come from the built-in generator, which follows the report's colours and dark mode.
- **Decision panel.** Reports whether the panel tool is loaded, allowed and keyed. It changes nothing.

It writes `.claude/deep-research.json` (and `.claude/deep-research-tokens.css` when your repository has a design). Commit both so everyone gets the same report. Without them, a run uses the defaults and the report says setup was not run.

### `/deep-research:research`

```
/deep-research:research "How do GitHub-hosted and self-hosted Actions runners compare on cost?"
/deep-research:research "Porównaj KSeF i e-faktury pod kątem obowiązków firmy" --size large
```

The skill runs only when you type the command. The report is written in the language of your question; to change that, say so in the question ("...in English"). `--size small|medium|large` overrides the size the run picks on its own.

When the run ends, the skill prints the link or path, the size, the rounds, how many claims were verified, how the panel agreed, and whether the completeness gate passed. It then offers three to five follow-up questions. Pick any of them and the same report is extended: citation numbers stay valid, and nothing already verified is rewritten.

A run aims to finish in about 10 minutes at small, 25 at medium and 60 at large (targets, to be confirmed by the evals), and uses many tokens. The tokens stay inside the workflow, not in your session. The report's "Confidence & method" section gives the run's total; the workflow runtime counts no tokens per step, so those rows read "not recorded".

## Configuration

The plugin's settings (`/plugin`, then Deep Research):

| Setting | Default | Meaning |
|---|---|---|
| `artifact_target` | `claude-artifacts` | `claude-artifacts` publishes a private artifact; `html` writes `report.html` and opens it. When the artifacts server is missing or a publish fails, the skill falls back to `html` and says so. |

The decision panel reads its keys only from the environment: `TYPESAFE_API_KEY` for Jev (`jev-1.16.0`) and `GEMINI_DECISIONS_API_KEY`, then `GEMINI_API_KEY`, for Gemini Decision 2 (`gemini-decision-2`).

The workflow's agents call the panel tool, so allow it or the run pauses on a permission prompt:

```json
{
  "permissions": {
    "allow": ["mcp__deep-research__research_judge"]
  }
}
```

The other agents need more. Retrievers and refuters call your search tools (for firecrawl: `mcp__firecrawl__firecrawl_search`, `mcp__firecrawl__firecrawl_scrape`, plus `WebSearch` and `WebFetch`). Retrievers and the script runner run the plugin's `node` scripts through Bash, and the writers write and edit files under `./research/`. If your permission mode asks before these, allow them too, or the run pauses on each prompt:

```json
{
  "permissions": {
    "allow": [
      "Bash(node:*)",
      "Write(research/**)",
      "Edit(research/**)",
      "WebSearch",
      "WebFetch"
    ]
  }
}
```

## Size tiers

The decision panel counts the sub-questions the answer needs, where the same point checked for several products counts once, and picks the matching size. When the two models disagree, the planner picks one of their two sizes; with one key there is no split and that model's size stands. `--size` skips the panel's choice.

| | small | medium | large |
|---|---|---|---|
| Sub-questions | up to 3 | 4–6 | 7–12 |
| Rounds | 1, plus 1 gap round | 2, plus 1 | 3, plus 1 |
| Retrievers per round | 3 | 5 | 8 |
| Fetches per retriever | 6 | 10 | 12 |
| Refuters on a critical claim the panel did not settle | 1 | 1 | 3 |

A critical claim is one with a number, a price, a date or a security statement. At every size, a claim the panel settles sees no refuter, critical or not.

## How verification works

Every finding is a claim plus a verbatim span quoted from a page the run saved. Checks run in this order:

1. **Code.** The span must appear in the saved page, the page must have answered with a success status, and duplicates are merged. A claim whose quote is not on the page, whose link is dead or whose saved page changed is dropped. A page that code cannot fetch but the retriever did read goes on to a refuter, which reads it live.
2. **Panel.** Two decision models each answer one yes-or-no question: does the quoted passage directly support the claim? One claim goes in each call to a model, never a batch, because mixed context makes the answers worse; the agent that carries the calls takes up to eight of them at a time. When both agree with confidence, the panel settles the claim; anything inside an uncertainty band goes on to the refuters. Each model has its own cutoffs, calibrated on labelled claims (see `hooks/panel.ts`). The support cutoffs let the panel accept a claim but not reject one: a true claim whose quote needs arithmetic or a second page scores as low as a false one, so a low score sends the claim to the refuters instead of dropping it.
3. **Refuters.** A claim the panel did not settle (the models disagree, a score falls in the band, or no answer came back) and a claim whose quote only the retriever's excerpt holds because code could not fetch the page go to refuter agents. When both models agree, their verdict stands for every claim, critical or not. A refuter starts from "refuted" and changes its answer only when the source text forces it to. A missing or failed vote counts against the claim, and the claim survives only with a majority in its favour.
4. **Completeness gate.** For each sub-question, the panel decides whether the verified claims meet the closing criterion written in the plan. A second question scores the whole answer, and a scout lists contradictions between claims. If anything fails, a gap round searches only for the gaps, the contradictions and recent changes (a "what changed in the last 12 months" query is planned for every sub-question). The loop stops at the size's round limit or fetch budget.
   A run also keeps a budget of 800 agent calls, because the workflow runtime stops a script at 1,000 and the run then leaves no report. Before a round's claims are checked, code counts the calls they need. When they do not fit, the run steps down in this order: it merges near-duplicate claims and keeps at most 10 primary, 5 reputable-secondary and 2 community claims per sub-question; it sends a critical claim to one refuter instead of three; it skips the closing round; and last it leaves the claims of lowest trust unchecked. Every step taken is listed under "Confidence & method", and what a skipped round would have searched for is under "Open questions". A large run with about 300 claims a round takes the first step in every round and the second in most.
5. **Report.** One writer composes the report from the verified claims only. What the gate could not close goes to "Open questions", never into the text as fact.
6. **Artifact checks.** Code checks that every section is present, every `[n]` resolves to a source that backs a verified claim, there are no dead or uncited sources, nothing is cut off, and a number in the summary matches the same number in the tables. The panel also answers whether the summary contradicts the findings. One repair pass fixes what the checks found; if it still fails, the skill refuses to publish and points to `report.json`. A report that is not valid JSON is written once more by the writer, then repaired, then recovered in code where only quotation marks or line breaks inside strings were left unescaped; the file as written is kept as `report.invalid.json`. If nothing makes it parse, the run ends with an error and keeps `state.json`, so no research has to run again.

## Privacy

**Your question leaves your machine.** It goes to the search engines behind your search tools and, when keys are set, to the decision-model APIs. Excerpts of the pages the run reads (the claim, its quote and the text around it) go to the decision models. Do not put anything confidential in the question, and read the TypeSafe and Gemini terms before you add a key. Without keys, nothing goes to a decision model.

The panel keeps a log of every call at `~/.cache/deep-research/compare.jsonl`. It holds claim ids, each model's score, the verdict and timings, not page text, questions or error bodies.

Publishing to `claude-artifacts` creates a private artifact on claude.ai; sharing it is your decision. `html` keeps everything on disk.

## Outputs

Everything lands in `./research/<slug>/`:

| File | Holds |
|---|---|
| `report.html` | The report. One file, no scripts, fonts or CDNs; light and dark themes; prints cleanly. |
| `report.json` | The report's data, checked before rendering. |
| `state.json` | Sub-questions, claims, sources and follow-ups. Follow-ups extend the report from it. |
| `pages/` | The saved page excerpts the quotes were checked against. |
| `artifact.json` | The artifact's slug and version, when published. |

The report's sections come in a fixed order: Answer, Decision table (when the question compares options), Findings, Contradictions, Open questions, Follow-ups, Sources, and Confidence & method last. A citation chip `[n]` is coloured by the source's trust tier. `assets/report/README.md` documents the template and the design tokens.

## Quality

First milestone (2026-12-21):

| Run | Runs | Time | Cost | Criteria covered | Checkable claims correct |
|---|---|---|---|---|---|
| Medium, with panel, after the coverage fixes | 3 | 24.5–33.3 min | $18.15–28.22 | 25/30 (83%) | 20/21 |
| Medium, with panel, before | 4 | 13.4–18.8 min | $7.00–10.75 | 27/40 (68%) | 50/51 |
| Medium, without panel | 2 | 7.4–9.1 min | $4.68–6.71 | 15/20 (75%) | 34/34 |
| Small (Python version support) | 1 | 3.8 min | $1.50 | 7/8 | 24/24 |
| Large (managed Kubernetes), after the fixes | 3 | 32.8–40.1 min | $39.06–45.82 | 26/30 (87%) | 11/11 |
| Large (EU CBAM), after the fixes | 1 | 49.3 min | $79.74 | 10/10 | 5/6 |

The coverage fixes brought every medium run to at least 8 of 10 criteria, at about 2.6 times the cost. The quality gap between runs with and without the panel is within noise, and the panel adds about a quarter to cost and two thirds to time. Earlier large runs failed on defects that are now fixed: a chart label that blocked the report, an empty check relay that dropped every claim, and the workflow's limit of 1,000 agent calls.

The eval data and the grader live in `evals/`; `pnpm eval:data pull deep-research` fetches the pinned archive.

## Limitations

- A verified claim means the saved source says it, not that it is true. Check the quote behind a number before you build on it.
- The checks read the page the run saved. A page that hides its content behind scripts or sits behind a login may not be readable by any tool, and its claims then do not survive.
- A critical claim is detected by pattern (digits and a word list in English and Polish). A fact stated in words with no number can pass as non-critical.
- Without both keys the panel is thinner: with one key it is a panel of one, with no second model to disagree, and with none the run says "no panel" and relies on refuters.
- Charts are drawn only from verified numbers; flow diagrams can use a diagram skill, but that skill keeps its own colours.
- No run resumes from a failed one. A failed run points to what it wrote; start it again.
- Deep Research does not install anything. A search tool, the artifacts server and a diagram skill are yours to provide.

## Reference material

Keep captures from other research tools under `evals/local/<source>/<topic>/`. They are not plugin components or Git-tracked fixtures. From the repository root, `pnpm eval:data pull deep-research` fetches the R2 archive pinned in [`evals/eval-data.json`](evals/eval-data.json), and `pnpm eval:data push deep-research` uploads and repins only the paths listed there.
