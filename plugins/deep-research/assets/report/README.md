# Report artifact

The deep-research report is one self-contained HTML file: `template.html` filled with the run's data, with `tokens.css` and `report.css` inlined into its `<style>`. It needs no fonts, scripts or CDNs, so the same file works offline and as a claude.ai artifact.

| File | Role |
| --- | --- |
| `tokens.css` | Default design tokens. The only place a colour, size, font, space, radius, shadow or duration is written. |
| `report.css` | Components. Reads tokens through `var()` only. |
| `template.html` | Page skeleton with Mustache placeholders. |
| `sample.html` | A filled report (GitHub Actions runners), CSS inlined. Its model, token, cost and panel figures are illustrative. |

## Direction

Three directions were prototyped on the sample content and compared at full size, light and dark:

- **Editorial** (chosen): a serif reading column capped at `--dr-measure` (40rem, about 70 characters), sans for data (tables, figures, labels, badges), and a sticky contents rail from 70rem. The report is read top to bottom like a briefing; the serif carries long prose and the sans marks what is data.
- **Briefing** (rejected): one centred sans column with no rail. It read like a generic docs page, and the key figures wrapped 3 + 1.
- **Wide desk** (rejected): sans body without a measure cap, findings in two columns. It was denser but broke reading order, and lines ran past 100 characters.

The point of view sits in the citation layer: every `[n]` is a chip coloured by trust tier, with a preview on hover and focus, and the sources list repeats the tier as a badge. Everything else stays neutral, with one accent (ink teal) for links, chips, the recommended column and focus.

## Components

In page order. Sections marked optional are left out when their data is empty.

| Component | Markup | Notes |
| --- | --- | --- |
| Masthead | `.dr-masthead`, `.dr-eyebrow`, `.dr-title`, `.dr-question`, `.dr-meta` | Kind and date, title, the question as asked, a short meta line. |
| Contents | `nav.dr-toc` | A wrapped inline list on narrow screens; a sticky rail from 70rem. |
| Answer | `#answer`, `.dr-bottomline`, `dl.dr-keyfigs > .dr-keyfig`, `.dr-points` | The bottom line, 2–4 key figures, 2–4 points. |
| Decision table (optional) | `#compare`, `.dr-table-wrap > table.dr-compare`, `.dr-table-note` | Options are columns. The recommended option gets `col.dr-compare__rec` (tint), `[data-recommended]` on its cells (side rules) and a `.dr-rec-flag` label. Below 48rem it scrolls sideways with the row labels pinned; from 48rem it shrinks to the column. |
| Findings | `#findings > article.dr-finding`, `h3`, `.dr-finding__answer`, `.dr-prose` | One per sub-question: the question (small sans), a one-sentence answer, then prose. |
| Citation chip | `a.dr-cite[data-tier] > .dr-cite__n + .dr-cite__preview`, wrapped with the word before it in `span.dr-cite-run` | Links to `#src-n`. The preview (title, tier, host) shows on keyboard focus, and on hover only where the device can hover. It is part of the link's accessible name. On touch the tap follows the link and `.dr-source:target` highlights the source. Chips grow and spread apart under `pointer: coarse`. |
| Callout | `div.dr-callout[data-tone="note"\|"warning"][role="note"]` with `.dr-callout__title` | Inside `.dr-prose`. |
| Figure slot | `figure.dr-figure[data-kind="chart"\|"diagram"]` with `.dr-figure__body` and `figcaption` (`.dr-figure__title` first) | The charts step renders an SVG or HTML into `.dr-figure__body`. `data-state="pending"` draws a dashed placeholder of fixed height. |
| Contradictions (optional) | `#contradictions`, `li.dr-conflict`, `.dr-status[data-status="resolved"\|"open"]`, `blockquote.dr-claim` | Two or more conflicting claims side by side, then the resolution. |
| Open questions (optional) | `#open-questions`, `ul.dr-open`, `.dr-item__why` | |
| Follow-ups (optional) | `#follow-ups`, `ol.dr-followups` | Suggested next questions, numbered. |
| Sources | `#sources`, `li.dr-source#src-n`, `.dr-tier[data-tier]` | Two columns from 48rem. Tier shown by label, colour and shape (filled dot, ring, hollow square). |
| Confidence and method | `#method`, `.dr-method__panel`, `dl.dr-stats > .dr-stat`, `.dr-meter`, `table.dr-models`, `.dr-method__notes` | A stat with `data-empty` renders muted: this is the "no decision panel" state. |
| Footer | `.dr-footer` | Generator, version, date. |

Print: light theme forced (also over `data-theme="dark"`), no contents rail, chips printed as `[n]`, each source URL on its own line under the title, figures, callouts and table rows kept whole.

Known limitation: the preview is CSS only, so it opens under the line at the paragraph's left edge (anchoring it to the chip would push it off a 375px screen), covers the lines below while shown, and cannot be hovered or dismissed with Escape as WCAG 1.4.13 asks. The same title and tier are one tap away in Sources, which is why the report ships no script for it.

## Tokens

All in `tokens.css`, prefixed `--dr-`. Colours are `light-dark()` pairs under `color-scheme: light dark`, so the page follows `prefers-color-scheme` and print takes the light half. `data-theme="light"` or `"dark"` on `<html>` pins a theme.

| Group | Tokens |
| --- | --- |
| Surfaces | `canvas` (page), `surface` (panels, popovers), `surface-sunken` (claims, inline code, meter track), `border`, `border-strong` |
| Text | `text-heading`, `text-body`, `text-muted` |
| Accent | `accent` (links, chips, bars), `accent-strong` (text on tint), `accent-tint` (chips, recommended column), `accent-line` (underlines, chip rings), `on-accent`, `selection`, `focus` |
| Callouts | `note`, `note-tint`, `note-line`, `warning`, `warning-tint`, `warning-line` |
| Tiers and status | `tier-primary`, `tier-primary-tint`, `tier-secondary`, `tier-secondary-tint`, `tier-community`, `tier-community-tint`, `positive`, `positive-tint` |
| Type | `font-reading`, `font-heading`, `font-ui`, `font-mono`; sizes `size-title`, `size-h2`, `size-h3`, `size-lead`, `size-body`, `size-ui`, `size-small`, `size-label`, `size-figure`, `size-code`, `size-print`; `leading-*`, `weight-regular\|medium\|bold`, `tracking-title`, `tracking-label`, `underline-thickness`, `underline-offset` |
| Space and shape | `space-1`…`space-8` (4–72px), `radius-sm`, `radius-md`, `radius-pill`, `rule`, `rule-strong`, `shadow-pop`, `duration-fast`, `ease-out` |
| Layout | `measure`, `page-max`, `rail`, `gutter`, `section-gap`, `table-column-min`, `table-label-width`, `keyfig-min`, `stat-min`, `claim-min`, `figure-pending-height` |
| Chip geometry | `chip-size`, `chip-min`, `chip-pad`, `chip-gap`, `chip-lift`, `chip-leading`, `badge-leading`, `badge-dot`, `preview-offset`, `preview-max`, `preview-min` |

The defaults use system faces only (Charter / Iowan Old Style / Georgia for reading, `system-ui` for data, `ui-monospace` for code). Contrast: body and muted text clear WCAG AA on `canvas` and `surface` in both themes, and each callout and tier text tone clears it on its own tint.

`report.css` has two kinds of raw value: the breakpoints `48rem` and `70rem` (custom properties cannot be used in media queries) and the screen-reader-only pattern (`1px`, `clip-path: inset(50%)`).

## Placeholder contract

`template.html` uses a Mustache subset: `{{x}}` is HTML-escaped text, `{{{x}}}` is trusted HTML the renderer built, `{{#x}}…{{/x}}` repeats over a list or shows a block when `x` is truthy, `{{^x}}…{{/x}}` shows a block when `x` is empty. Dotted names (`answer.figures`) and `{{.}}` (the current item) work. Every user-facing word comes from data, so a Polish report uses the same template with Polish `labels`.

The synthesizer writes prose with `[n]` markers and inline HTML limited to `strong`, `em`, `code`, `a`, `p`, `ul`/`ol`/`li`, callouts and figure slots. The renderer then:

1. Replaces each `[n]` in a `{{{…}}}` field with the chip markup below, and wraps the word before a run of chips, the chips and a trailing punctuation mark in `<span class="dr-cite-run">` so they never break apart. An `[n]` with no matching source fails the render, and so does a source no claim cites.
2. Inlines `tokens.css`, then `report.css`, then the repo override (if any) into `css`.
3. Derives `toc` from the sections that are present, `compare.columnCount` (options + 1), and the flags `answer.hasFigures`, `hasContradictions`, `hasOpenQuestions`, `hasFollowUps`, `method.hasNotes`.
4. Fails if any `{{` or `}}` is left in the output.

```html
<a class="dr-cite" href="#src-3" data-tier="primary"><span class="dr-cite__n">3</span><span class="dr-cite__preview" role="tooltip"><span class="dr-cite__title">Blacksmith pricing</span><span class="dr-cite__where"><span class="dr-tier" data-tier="primary">Primary</span>blacksmith.sh</span></span></a>
```

| Placeholder | Type | Notes |
| --- | --- | --- |
| `lang` | text | BCP 47 tag of the report language (`en`, `pl`). |
| `title` | text | Short noun phrase; also `<title>`. |
| `searchSummary` | text | 2–4 sentences for `claude:search` (claude.ai artifacts). |
| `question` | text | The question as the user asked it. |
| `date.iso`, `date.display` | text | Report date. |
| `labels.*` | text | `skip, kind, contents, answer, compare, recommended, findings, contradictions, resolution, openQuestions, followUps, followUpsIntro` (may be empty), `sources, accessed, method, modelsCaption, step, model, tokens, cost, total`. |
| `meta[]` | `{label, value}` | 3–4 items, e.g. size, sources, claims verified, confidence. |
| `toc[]` | `{id, label}` | Derived: ids are `answer, compare, findings, contradictions, open-questions, follow-ups, sources, method`. |
| `answer.bottomLine` | html | 1–3 sentences with `[n]`. |
| `answer.figures[]` | `{label, value, display, claim, note}` | `value` is the machine number (`48`), `display` what readers see (`$48`), `claim` the claim id. `note` is html. |
| `answer.points[]` | html | |
| `compare` | object or absent | Absent when the question does not compare. |
| `compare.intro` | html, optional | Assumptions behind the table. |
| `compare.caption` | text | Short accessible name of the table (visually hidden). |
| `compare.criteriaLabel` | text | Header of the first column. |
| `compare.options[]` | `{name, recommended?}` | At most one `recommended: true`. |
| `compare.rows[]` | `{label, cells[{html, recommended?}]}` | One cell per option; the renderer copies `recommended` from the option. A cell that repeats a key figure wraps it in the same `<data value data-claim>` (see Number consistency). |
| `compare.notes[]` | html | Notes under the table. |
| `findings[]` | `{id, question, short, body}` | `id` is a slug; `short` (html) is the one-sentence answer; `body` is html. |
| `contradictions[]` | `{topic, status, statusLabel, claims[{text, attribution}], resolution}` | `status` is `resolved` or `open`; `text`, `attribution` and `resolution` are html. |
| `openQuestions[]` | `{question, why?}` | html. |
| `followUps[]` | `{question, why}` | text; 3–5 items, the same list the skill offers through AskUserQuestion. |
| `sources[]` | `{n, title, url, host, tier, tierLabel, accessed{iso, display}}` | `tier` is `primary`, `reputable-secondary` or `community`. |
| `method.stats[]` | `{label, value, meter?, detail?, empty?}` | `meter` is 0–100. Use `empty: true` with value "No decision panel" (in the report language) when the panel did not run. |
| `method.steps[]` | `{step, models[], tokens, cost}` | One row per pipeline step. `models` lists model ids, one per line in the cell (a panel step lists each judge). |
| `method.totalTokens`, `method.totalCost` | text | |
| `method.notes[]` | html | Unverified claims, "setup was not run", other caveats. |
| `footer` | html | |

Number consistency: every key figure is `<data value="48" data-claim="c-gh-free">$48</data>`, and the decision-table cell (or finding) stating the same number wraps it the same way, with the same `data-claim` and `value`. A check collects `data[data-claim]`, fails when one claim carries two different values, and warns when a claim appears only once (nothing to cross-check). A range keeps `value` on the bound that matches the key figure: `<data value="16.80" data-claim="c-aws">$16.80</data>–$21`.

## Overriding with a repo DESIGN.md

`/deep-research:setup` reads the repo's `DESIGN.md` and the token file it names, and writes an override that is inlined after `tokens.css`. The override sets `--dr-*` tokens only; `report.css` never changes. Map by role, not by colour:

| Report token | Take the repo's role for |
| --- | --- |
| `canvas`, `surface`, `surface-sunken` | page background; cards and panels; inset areas and table headers |
| `border`, `border-strong` | hairlines; stronger rules or diagram lines |
| `text-heading`, `text-body`, `text-muted` | headings; body text; secondary text and captions |
| `accent`, `accent-strong`, `on-accent`, `focus`, `selection` | link / primary colour; its text-safe shade; text on it; focus ring; selection |
| `accent-tint`, `accent-line` | a light tint of the primary (an info or success background works); a mid tint for underlines |
| `warning*`, `positive*` | the repo's warning and success tones and backgrounds |
| `tier-community` | a secondary, non-alert hue |
| `font-heading`, `font-reading`, `font-ui`, `font-mono` | display, text and code families |
| `size-*`, `space-*`, `radius-*` | the repo's type scale, spacing and radii, when it defines them |

Keep the repo's `light-dark()` pairs, or write a dark block under `@media (prefers-color-scheme: dark)`. If the repo defines its tokens without a dark theme, leave the report's dark values in place. A repo font that is not installed on the reader's machine falls back to the next family in the stack; inline it as a base64 `woff2` `@font-face` only if the look depends on it, because it adds its size to every report.

Example for this repository (`docs/DESIGN.md`, `brand/tokens.css`): inline `brand/tokens.css`, then

```css
:root {
  --dr-canvas: var(--canvas);        --dr-surface: var(--panel);      --dr-surface-sunken: var(--tray);
  --dr-border: var(--border);        --dr-border-strong: var(--diagram-line);
  --dr-text-heading: var(--heading); --dr-text-body: var(--text);     --dr-text-muted: var(--muted);
  --dr-accent: var(--primary);       --dr-accent-strong: var(--primary);
  --dr-accent-tint: var(--success-bg); --dr-accent-line: var(--selection);
  --dr-on-accent: var(--on-primary); --dr-focus: var(--focus);        --dr-selection: var(--selection);
  --dr-warning: var(--warning);      --dr-warning-tint: var(--warning-bg); --dr-warning-line: var(--warning);
  --dr-positive: var(--success);     --dr-positive-tint: var(--success-bg);
  --dr-tier-community: var(--warning); --dr-tier-community-tint: var(--warning-bg);
  --dr-font-heading: var(--font-display); --dr-font-reading: var(--font-text);
  --dr-font-ui: var(--font-text);    --dr-font-mono: var(--font-code);
  --dr-radius-md: var(--radius-panel); --dr-radius-sm: var(--radius-inset);
}
```

`tier-community` colours badge text, so it maps to `--warning` here rather than `--secondary`: this repo's DESIGN.md keeps clay off text.
