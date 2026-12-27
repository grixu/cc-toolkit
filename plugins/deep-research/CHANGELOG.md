# Changelog

All notable changes to the **deep-research** plugin will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-12-27

### Added

- Initial Deep Research plugin structure and a local location for research workflow references
- `/deep-research:research` runs a Dynamic Workflow that plans a coverage list, retrieves findings with verbatim evidence, checks every claim, closes gaps in bounded rounds, writes the report once and checks it. The report is published as a private Claude artifact or saved as HTML, and follow-up questions extend the same report
- Size tiers (small, medium, large) picked by the decision panel from the number of sub-questions the answer needs (the same point checked for several products counts once), with `--size` to override; when the two models disagree, the planner picks one of their two sizes
- Claim verification in layers: code checks of each quote and link, a one-claim decision panel (TypeSafe Jev 1.16 and Gemini Decision 2, with separate cutoffs per backend that can accept a claim but never reject one on support alone), then refuter agents only for the claims the panel did not settle. When both models agree, their verdict is final, critical claim or not. With one key the panel is a panel of one; with none the run says "no panel"
- `research_judge` mod tool and `judge-caller` agent that carry panel calls from the workflow, with a log of scores at `~/.cache/deep-research/compare.jsonl` that holds no page text
- Completeness gate per sub-question and for the whole answer, a conflict scout, and gap rounds that search only for what is missing, contradicted or recently changed
- Report template with a fixed section order (Confidence & method last), design tokens, light and dark themes, print styles and number-consistency checks, plus a dependency-free SVG generator for bar, grouped-bar and line charts, comparison tables and flow diagrams
- `/deep-research:setup`: maps a repository's `DESIGN.md` and tokens onto the report, chooses search tools and their fallback order, picks an optional diagram skill, checks the panel, and writes `.claude/deep-research.json`
- Setting `artifact_target`; the decision panel reads its keys only from the environment (`TYPESAFE_API_KEY`, `GEMINI_DECISIONS_API_KEY` or `GEMINI_API_KEY`)
- A report that is not valid JSON no longer ends a run without a report. The writer's file is parsed as soon as it is written and the writer gets one more attempt with the places to correct; `check-report` always writes its check file, with the line, column and an excerpt of every place that does not parse, so the repair pass can fix them; after the repair, code escapes the quotation marks and line breaks left bare inside strings (`check-report --recover`, the original kept as `report.invalid.json`). If the file still does not parse, the run ends with the error `report-unparseable` and keeps `state.json`
- A broken figure no longer holds a report back. A figure spec that fails its check (an accent that matches no series, a value from an unverified claim, a spec placed nowhere, a marker without a spec) still goes to the repair pass first; one that is still wrong afterwards is left out by `check-report --sync --recover`, with its marker, and the report's method notes say "Figure omitted (<id>): <reason>". The check reports it as the warning `figure-omitted`
- Agent-call budget of 800 per run, under the workflow runtime's limit of 1,000: a round whose claims need more calls keeps fewer claims, then one refuter per critical claim, then skips the closing round, and the report's method section lists each step taken
- Panel support questions are carried eight to an agent, each still one claim per model query. A call the tool refuses because the courier dropped or reshaped an argument is sent once more alone instead of being lost
- A follow-up run gets its own size from the panel, never larger than the report it extends; it records the earlier gaps it answers as resolved (closing the sub-questions they came from) and settles the contradictions it answers, and the report shows the method of every run in a table
- Braces in text taken from the web no longer stop the render; `check-report` flags only a miswritten figure marker (`miswritten-figure-marker`, was `stray-braces`) and a marker outside a finding body (`figure-outside-finding`)
- Tokens per step read "not recorded" instead of a dash, since the workflow runtime counts tokens only for the whole run
- Rewriting a state part that the file-writer keeps miscopying is split only as finely as the remaining agent calls allow, so the report still gets written
- The research skill reads `.claude/deep-research.json` at the repository root, where setup writes it
- The planner lists what the question explicitly asks for, and the coverage checks and the report writer are held to every ask for every option: open ones are answered with what is known, derived ones (a recommendation, when each option fits) are worked out from cited claims
- Retrievers extract the reason a source gives for a warning, requirement or restriction, not only the rule
- Key figures may be dates and versions as well as numbers, checked against the wording of their claim
- A state part copied with one closing brace too many or too few is still accepted when it matches the fingerprint the workflow sent
- A code-check page that comes back without its findings is asked for up to three times, the last on Sonnet. If it still does not arrive, the run goes on: refuters read that page's claims against their sources, the ones that pass are marked as not code-checked, and the report's method section and open questions say so. A run no longer stops with `code-check-failed`
- Eval set of 24 questions with fact-sheets, a claim grader and judges (`evals/`), with data in R2
- ADRs 0003 (decision panel), 0004 (size tiers) and 0005 (report template)
- CI step that runs the plugin's Node tests
- The report check holds a report back only for structural problems (a missing section, an unresolved or unverified citation, cut-off text, disallowed HTML, a malformed figure, one claim stated with two values). A number that may differ between the answer and a table, or between a figure and its claim, is a warning: it gets the one repair pass, and what remains is delivered with a "Possible inconsistencies" note in the report's method section and listed by the skill
- The number-consistency check no longer flags a value the table row lists as an alternative: a higher tier, a plan's allowance, or the volume the row is worked out for
