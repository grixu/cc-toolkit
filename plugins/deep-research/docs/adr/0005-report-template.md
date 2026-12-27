# The report is one fixed template, driven by design tokens, with the method last

Status: accepted

## Context

A research report is read to learn an answer, then checked by the readers who doubt it. Earlier tools differed: some led with the method, some buried the open questions, and one printed a summary that disagreed with its own table. The report also has to work as a Claude artifact (no scripts, no CDN, no web font) and offline, and it should look at home in a repository that has its own design.

## Decision

**A fixed section order.** Every report has these sections, in this order; a section with no data is left out:

1. Answer: the bottom line with its key figures and points.
2. Decision table (only when the question compares options).
3. Findings, one per sub-question, with `[n]` citations.
4. Contradictions and how each was settled.
5. Open questions.
6. Follow-ups.
7. Sources, with access date and trust tier.
8. Confidence & method: size, rounds, share of claims verified, panel agreement, the models used per step, tokens. An extended report lists the method of every run, the newest last.

**The method comes last, after the sources.** The reader's first screen is the answer. Confidence & method is for the reader who wants to audit, and it reads best once they have seen the sources it counts. Placing it after Sources also keeps the section order a reading order: answer, evidence, the evidence's provenance, the process.

**One template, filled from data.** `assets/report/template.html` is a Mustache subset filled by `scripts/render.mjs` from `report.json`. The writer produces prose with `[n]` markers and limited inline HTML; the renderer turns each marker into a citation chip coloured by trust tier, derives the contents, fails on an unresolved `[n]`, a source nothing cites, or a placeholder the template itself leaves in the output (braces in report data are text and render as written), and sanitises every SVG it embeds. Every user-facing word comes from data, so a Polish report uses the same template with Polish labels.

**The look comes from tokens.** All colours, type, space, radii and motion are `--dr-*` custom properties in `tokens.css`, with colours as `light-dark()` pairs. `report.css` reads them through `var()` only. The default direction is editorial: a serif reading column capped at about 70 characters, sans for data, a contents rail from 70rem, and one accent colour. The citation layer carries the personality.

**`/deep-research:setup` overrides tokens, never components.** It reads the repository's `DESIGN.md` and the token files it names, maps them to `--dr-*` by role (a link colour to `accent`, a warning background to `warning-tint`), and writes `.claude/deep-research-tokens.css`. The renderer inlines it after the defaults. Type scale and spacing are not mapped, because the layout is tuned to its own. A repository with no dark theme keeps the report's dark values.

**Checks tie the report to the claims.** Code checks the sections, the citations, truncation and disallowed HTML. Key figures carry `<data value data-claim>`, and a check fails when one claim shows two values or when a summary figure differs from the table's. The panel then answers whether the summary contradicts the findings.

## Consequences

- Reports are comparable run to run, and a reader always knows where to look for the open questions and the method.
- A repository gets its own look with a `DESIGN.md` and one setup run; the components stay the same, so a token mapping cannot break the layout.
- The mapping is by name and role, so a surprising pairing is possible. Setup shows the table before it writes.
- Contents, citation previews and dark mode need no script, at a cost: the preview cannot be dismissed with Escape, and the same information is one tap away in Sources.
- A new section means a template change and a check change together, not an edit to one report.

## Considered options

- **Method first.** Rejected: it makes the reader scroll past the process to reach the answer.
- **A free-form report from the writer.** Rejected: it cannot be checked by code, and sections went missing in the earlier runs.
- **Reuse `researcher`'s visual layer.** Rejected by the plan: components and CSS were written fresh; only checked pipeline ideas carried over.
- **Let the repository's CSS replace `report.css`.** Rejected: it would break the layout and the print rules. Tokens are the contract.
