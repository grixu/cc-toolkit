# Reviewing a whole stack

`/start-cr` reads this when `--stack` was passed, or when the user answered its stack question with the whole stack. One set
of Scanners reads everything from the trunk to the top layer as one change. Every rule of the command holds, except where a
section below replaces it.

## Scope (Step 1)

`--stack` takes no paths and no `--base`. It goes with `--pr <number>`, which then names any pull request of the stack, and with
`--spec`. `--since-last` and `--all` have no effect, because a whole-stack review keeps no history: say so when one was passed.

Fetch the remote, then ask for the stack from the user's checkout (add `--pr <number>` under `--pr`):

```bash
git fetch origin
node ${CLAUDE_PLUGIN_ROOT}/scripts/stack_layers.mjs show --checkout <the user's checkout>
```

- **`whole` is `null`, or the command fails** → say that no stack was found, or give the reason from `stack.notes` or the error
  when there is one, and carry on without `--stack`.
- **`source` is `ancestry`** → carry on, and say that the layers are guessed from local branches.
- **`whole.notes`** names what the review will not see, such as commits the top never took in. Tell the user before the
  Scanners start.

`whole.below` and then `whole.current` are the layers from the bottom up, the last one being the top. `whole.checked_out` is
the layer the user stands on, or `null`.

Decide about reviewer mode as Step 1 does, by the author of the pull request `--pr` names, or else of the checked-out branch.
It then holds for the whole stack, the user's own layers included.

Review the top in a detached worktree: `git worktree add --detach <repo>.worktrees/cr-stack-<first 8 characters of the commit>
<whole.current.head>`, or the one already there from an earlier run. When the user's checkout is at that commit and
`git status --porcelain` prints nothing, review there instead. The user's uncommitted work is not covered: say so when there is any. Resolve the list once, and use this checkout wherever the
command reads the change:

```bash
python3 ${CLAUDE_PLUGIN_ROOT}/scripts/get_changes.py -C <that checkout> --scope committed --base <whole.trunk_base>
```

## Context directory (Step 2b)

Record the stack with this command in place of `record`, and run neither `delta` nor `narrow`:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/stack_layers.mjs record-whole --context <the context directory> --checkout <the user's checkout>
```

Add `--pr <number>` under `--pr`. When it fails because the top moved, start again from Scope.

## Findings by layer (Steps 4 and 5)

Merge as usual. The marks `(fixed in <branch>)` and `(rewritten in <branch>)` cannot occur, since nothing lies above the top.
Then write `<context>/sites.json`, one entry for each bullet that goes under a file, and ask which layer it belongs to:

```json
[{ "id": 1, "path": "src/checkout/total.ts", "lines": "L18, L34-36" }]
```

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/stack_layers.mjs assign --context <the context directory>
```

When the command fails, say why in the report, and judge the layer of each finding from the diffs of the layers as under **None** below.

Each answer lists under `layers` who introduced the cited lines: `lines` as in the report, and `lines_at_head` as that
layer's own head has them.

- **One layer** → the finding is that layer's.
- **Several layers** → the layer whose lines hold the defect. When the defect needs the lines of two layers, the higher one, because it did
  not exist before. A bullet that collapses separate sites of one rule is split, one bullet for each layer.
- **None** → no layer wrote these lines: the finding is about old code, or about something removed. `changed_by` names the
  layers that change the file. Read what each did, `git diff <its base> <its head> -- <path>`, and take the one whose change makes the
  finding true. When the cause sits in another file, take the layer that changed that one.
- **Still none**, as for a requirement of the spec that no layer meets → `No single layer`.

In the report, the `###` file headings stand under a heading for each layer, from the bottom up. Layers without a finding
are left out:

```markdown
## Layer 2 of 3: feat/rates (#12)

### src/checkout/total.ts
- …

## No single layer
```

A file may appear under several layers. `Conventions` and `Headline` stay above the first layer, and the blocks from `Not flagged` on
stay below the last. Line numbers are those of the top, and the scope in the title says so: `whole stack (<trunk> → <top branch>, lines as in <top branch>)`.

## Fixes (Steps 6 and 7)

**Only the layer in `checked_out` is ever edited**, at every apply level, and only in the user's checkout. Everything else is
`report-only` here: a finding of another layer, one under `No single layer`, and the boy-scout extras. Never switch the user's branch, never edit or commit in the
worktree, and never move another branch. With `checked_out` `null` there is nothing to apply, so ask no menu.

- Say in the menu how many findings belong to other layers and are only listed.
- Read and edit each site in the user's checkout, at its `lines_at_head` and by content. When the code there differs from
  the report, the fix goes back to the user.
- Every `git` command and the build and tests run in the user's checkout. `<base>` in fixup mode is the `base` of the checked-out
  layer.
- Offer no push, under `--pr` either: the commits are on the user's branch, not in the worktree. Say in the wrap-up that they
  are local.
- Skip the question about dismissals. A finding is dismissed in a review of its own layer.

The wrap-up lists the fixes for other layers under one heading for each branch, lowest first, with site and fix. Say that a fix in a
lower layer has to reach the layers above it by a merge or a rebase, so the lowest one comes first. Name the worktree and how to remove it (`git worktree remove <path>`).

## Reviewer mode

Write one draft for each pull request instead of one for the review. Take the authors from `gh pr view <number> --json author,url,state`. A layer without an
open pull request, or whose pull request is the user's own, gets no draft: list its findings with the branch in the wrap-up.

Each draft follows the command's section, with these differences:

- `commit_id` is the `head` of the layer, and each comment sits at `lines_at_head`. It must lie inside a hunk of
  `git diff <base> <head> -- <path>` of that layer. With `lines_at_head` `null`, or outside every hunk, the finding is `file-level`.
- The search for points that reviewers already raised runs for each pull request, against its own comments and `head`.
- The review body holds only what concerns that pull request. A finding under `No single layer` goes into no draft.

Close with **one** `AskUserQuestion` for all of them, naming each pull request with its number of comments: **Post all as COMMENT
reviews** or **Keep the drafts**. After a yes, post them one after another from the bottom up, and report the URL of each. When one fails, go on with
the rest and name it with its error. Before you try it again, check `gh api repos/<owner>/<repo>/pulls/<number>/reviews`, because
a request that timed out may still have been posted.
