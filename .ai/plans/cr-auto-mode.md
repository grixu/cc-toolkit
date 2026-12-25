# code-review: auto mode and a default commit mode

`/start-cr` can apply fixes without the apply menu, at two levels, switched on for one run by a flag
or permanently by a plugin option. A second option sets the commit mode, with or without auto.

## Behaviour

| | menu (today) | `--auto` (standard) | `--fullAuto` (full) |
|---|---|---|---|
| Safe fixes | if picked | applied | applied |
| Boy-scout, mechanical | if picked | applied | applied |
| Structural walk, incl. `security`, `correctness` and structural boy-scout | each asked | not applied, listed in the wrap-up | applied one at a time, no question |
| Verified problem the menu offers as its own option (no rule, or a one-edit `wrong-implementation`) | if picked | listed in the wrap-up | applied |
| Report-only class | never | never | never |

- Options: `auto_apply` = `off` (default) \| `standard` \| `full`; `commit_mode` = `ask` (default) \|
  `family` \| `fixup` \| `one` \| `none`.
- A flag beats the option, so `--auto` lowers a saved `full` for that run. Both flags together mean full.
- An unset option reaches the body as literal `${user_config.…}` text. That and any unknown value read
  as `off` and `ask`.
- `commit_mode` set, no auto: the menu drops its commit question and uses the saved mode.
- Auto with `commit_mode` on `ask`: `family`, today's recommended mode.
- `fixup` on a branch with no commits of its own: `family`, said in one line.
- Auto never calls `apply_decision`: standard applies no walk fix and full asks about none.
- A fix that cannot be applied as approved is skipped and listed with its reason, never substituted.
- Build and tests still run once at the end. A failure is reported with the commits made; nothing is
  reverted.
- Reviewer mode ignores auto: nothing is edited, and posting still asks.
- Unchanged questions, because they do not choose fixes: scope, spec offer, someone else's PR,
  external reviews, decision backend for change types, push under `--pr`.

## Steps

- [x] `.claude-plugin/plugin.json`: add `auto_apply` and `commit_mode` to `userConfig`. No version bump.
- [x] `commands/start-cr.md`, mode resolution: one block in Step 1 parses the flags, reads both options
  and settles the apply level and commit mode; later steps refer to it. The options are read here
  because `references/*.md` get no substitution. State the level in one line before the review starts.
- [x] `commands/start-cr.md`, every place that assumes the menu: frontmatter description and
  `argument-hint`, the intro, the end of Step 5, Step 6 (menu, commit question, saved selection,
  "nothing structural without an explicit yes", approved-fix rule, walk, decision model), Step 7 and
  `report_shape_reminder`.
- [x] `commands/start-cr.md`, wrap-up in auto: fixes applied without a question, then fixes left for
  the user, each with its site and reason.
- [x] `references/merge-contract.md`, Fix risk: say that auto cuts by the same classes, and allow full
  where the text requires a fix's "own yes".
- [x] `codex/skills/start-cr/SKILL.md`: pass both flags through; the "menu has no default, stop" rule
  holds only without them. The options do not exist under Codex, so only the flags work there.
- [x] Evals: from written lens files, one case each for `--auto` (no menu, safe fixes committed per
  family, walk fixes untouched and listed) and `--fullAuto` (walk fixes land, report-only do not), and
  a saved `commit_mode` without auto (menu has one question). Extend `checks/menu-and-commits.mjs`.
  Run them with `scripts/run-evals.sh code-review <pattern>` on an eval account, plus eval-26 for the
  unchanged menu. Result over 8 runs each: eval-26 and eval-65 8/8, eval-63 7/8, eval-64 6/8. Two
  failures misread a lens file as having no header and asked about it, one saved a summary instead of
  the full report.
- [x] Live probe of the saved options in a real session, since the evals feed the body as text.
- [x] `README.md`, `CONTEXT.md` (term: Auto mode), `CHANGELOG.md` `[Unreleased]`.
- [x] Plugin description: "Changes nothing until you pick the fixes to apply" stops being true. Rewrite
  it through cw-scribe, cw-reader and cw-ai-check, identical in both `plugin.json` files and
  `marketplace.json`.
- [x] Docs site, EN and `pl/` together: `start-cr.mdx`, `reference.md`, `how-it-works.md`, `codex.md`,
  `index.mdx`; anti-slop, then `pnpm -C docs build`.
- [x] Checks through the `verify` skill: `verify-plugins.mjs`, `claude plugin validate`, `claude plugin test`.
  The last one exits 1 locally: 20 git-ignored eval fixtures pulled from R2 do not load as mod tests.
  All 30 tests under `tests/` pass.

Not in this plan: auto for headless callers (`cr-merge`), a release, a flag that switches a saved auto
off for one run.
