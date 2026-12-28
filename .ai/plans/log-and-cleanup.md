# Quieter Jev mods, two plugins removed

Removes `codex-plan-improver` and `researcher`, and cuts what `jev-skill-suggestion` and
`fast-jev-compaction` print to the user. No version bumps; releases go through the `release` skill.

## 1. Remove codex-plan-improver and researcher

- [x] Delete `plugins/codex-plan-improver/` and `plugins/researcher/`.
- [x] `marketplace.json`: drop both entries and add
      `"renames": { "codex-plan-improver": null, "researcher": null }`, so existing users see
      "Removed from the marketplace" instead of a "not found" error. `forceRemoveDeletedPlugins` stays off.
- [x] Root `README.md`: both table rows and both requirements rows. Added: the missing deep-research row, since the research table lost its only entry.
- [x] Docs, en and pl: both plugin page directories, changelog sections, links in `lifecycle/plan.mdx`,
      `fd3/grill-topic.mdx` (point to deep-research) and `deep-research/index.mdx`;
      `lifecycle.ts` entries and the `LifeMap.astro` position.
- [x] Examples naming a removed plugin: `scripts/release.sh`, `CLAUDE.md`, the deep-research README.
- [x] Keep fd3's own `researcher` agent, its evals and the `researcher*` pattern in `run-evals.sh`.

## 2. jev-skill-suggestion: one status line, one kind of log

Claude Code prefixes status and log lines with the mod's name, so the texts carry no prefix of their own.

| When | Status row | Transcript log |
|---|---|---|
| Working | `on · 58 skills, 57 hidden · ~2.3k tokens saved` | none |
| No key | `on (built-in classifier) · 58 skills, 57 hidden · ~2.3k tokens saved` | none |
| Key set, requests fail | `not working: typesafe 401` | `typesafe requests fail (401); no skills are suggested. Check TYPESAFE_API_KEY.` |

- [x] Count skills from `$.command.list()` and estimate tokens as characters / 4 of the hidden listing lines,
      so the numbers survive `/jev-skill-suggestion:setup`. With `hideListing` off, show `none hidden`.
      Changed: the estimate is capped at 1% of the context window, Claude Code's own limit for the listing.
- [x] Log a failure once, and again only after a request has succeeded in between. HTTP and network errors count
      at once; timeouts count after 3 in a row, because the budget is only 800 ms.
- [x] Remove every other log line, the `logDecisions` option, and the formatters, timing and state only they used.
- [x] Keep the error logs of `/jev-skill-suggestion:setup`: they answer a command the user ran.

## 3. fast-jev-compaction: one short message per compaction

| When | Now | After |
|---|---|---|
| Compacted | toast + log with internal stats, plus `decisions:` lines | toast `Context cut by 42%, no summary needed` |
| Too little to remove | toast + log with internal stats, plus `decisions:` lines | toast `Little to remove, using the usual summary` |
| No key | toast + log on every compaction | nothing |
| Key set, requests fail | toast + log | one log `typesafe requests fail (401); using the usual summary. Check TYPESAFE_API_KEY.` |
| Auto-compact could not start | log | nothing |
| Conversation cannot be fitted, or the answer is malformed | toast + log | toast `Could not trim this conversation, using the usual summary` |

- [x] Toasts use the default 4 s instead of 15 s.
- [x] Failure log follows the same once-until-success rule as in section 2.
- [x] Without a key, stop requesting compaction at `compactAtPercent`: today the mod then triggers the usual summary
      at 60% context, earlier than Claude Code would, with no benefit.
- [x] Remove `decisionLog`, `decisionLogLines`, `summarize` and their tests, unless an eval imports them.

## 4. Docs and checks

- [x] Update both plugins' README, `CHANGELOG.md` `[Unreleased]` and docs pages (en, pl).
- [x] Mod tests through `register`: a healthy run logs nothing; a failing key logs once across several prompts;
      no key logs nothing; the status shows the right counts.
- [x] Run the `verify` skill and the docs build, whose link validator catches links to removed pages.
