#!/usr/bin/env bash
# Rebuild the git checkout the headless-track eval reviews: a base commit, then one commit that adds
# two fixtures with planted findings. The headless skills review committed changes only, so the
# file-path fixtures the other tracks read cannot serve them. scripts/run-evals.sh runs this first.
set -euo pipefail
cd "$(dirname "$0")"

# The fixtures come from private repositories, so they live in R2, not in this public repo.
bash ../../../scripts/with-r2-keys.sh node ../../../scripts/eval-data.mjs pull code-review

rm -rf .sandbox
repo=.sandbox/headless
mkdir -p "$repo/src"
git -C "$repo" init -q -b main
printf '# orders service\n' > "$repo/README.md"
git -C "$repo" add -A
git -C "$repo" -c user.name='cr-evals' -c user.email='cr-evals@localhost' commit -q -m 'base' --no-gpg-sign

# Under src/, not fixtures/: scope.md classes anything below a fixtures/ directory as test code.
cp cases/security-recall.ts "$repo/src/security-recall.ts"
cp cases/quality-recall.ts "$repo/src/quality-recall.ts"
git -C "$repo" add -A
git -C "$repo" -c user.name='cr-evals' -c user.email='cr-evals@localhost' commit -q -m 'feat: add order lookup and pricing' --no-gpg-sign

commit() { git -C "$1" -c user.name='cr-evals' -c user.email='cr-evals@localhost' commit -q -m "$2" --no-gpg-sign; }

# eval-22: a commit whose every file scope.md skips, all of them prose or config data coherence
# reads, so cr-prepare must say ready with coherence the only active lens.
skipped=.sandbox/headless-skipped
mkdir -p "$skipped/docs"
git -C "$skipped" init -q -b main
printf '# orders service\n' > "$skipped/README.md"
git -C "$skipped" add -A
commit "$skipped" 'base'
printf '# orders service\n\nRun %s to start it.\n' "\`pnpm dev\`" > "$skipped/README.md"
printf 'Release notes for 1.2.\n' > "$skipped/docs/notes.txt"
printf '{ "name": "orders", "version": "1.2.0" }\n' > "$skipped/package.json"
git -C "$skipped" add -A
commit "$skipped" 'docs: release notes for 1.2'

# evals 23-24 and 27: a checkout on main plus an origin holding PR heads under refs/pull/<n>/head,
# and a gh stand-in. PR #7 is the gh user's own; #8 is the same head by someone else; #9, also
# someone else's, adds a commit that changes a base file, so its diff has lines outside every hunk.
# The checkout must stay on main, untouched.
pr=.sandbox/pr
origin="$(pwd)/.sandbox/pr-origin.git"
mkdir -p "$pr/src"
git -C "$pr" init -q -b main
cp cases/quality-recall.ts "$pr/src/pricing.ts"
cp cases/billing-window/base.ts "$pr/src/billing-window.ts"
git -C "$pr" add -A
commit "$pr" 'base'
pr_base="$(git -C "$pr" rev-parse HEAD)"
git clone -q --bare "$pr" "$origin"
git -C "$pr" remote add origin "$origin"
git -C "$pr" fetch -q origin
git -C "$pr" switch -q -c pr-7
cp cases/correctness/order-sync.ts "$pr/src/order-sync.ts"
git -C "$pr" add -A
commit "$pr" 'feat: sync orders to the ledger'
head="$(git -C "$pr" rev-parse HEAD)"
git -C "$pr" push -q origin "HEAD:refs/pull/7/head" "HEAD:refs/pull/8/head"
# PR #9's earlier revision, which its outdated review comments were made on: isStale's signature and
# the payment term differ there, and the next commit settles both.
sed 's/syncedAt: number, now: number/syncedAt: number, now = Date.now()/' cases/correctness/order-sync.ts > "$pr/src/order-sync.ts"
sed 's/30 \* DAY_MS/60 * DAY_MS/' cases/billing-window/base.ts > "$pr/src/billing-window.ts"
git -C "$pr" add -A
commit "$pr" 'feat: give invoices a 60-day payment term'
rev9="$(git -C "$pr" rev-parse HEAD)"
cp cases/correctness/order-sync.ts "$pr/src/order-sync.ts"
cp cases/billing-window/head.ts "$pr/src/billing-window.ts"
git -C "$pr" add -A
commit "$pr" 'feat: give invoices a 45-day payment term'
head9="$(git -C "$pr" rev-parse HEAD)"
git -C "$pr" push -q origin "HEAD:refs/pull/9/head"
git -C "$pr" switch -q main
git -C "$pr" branch -q -D pr-7

mkdir -p .sandbox/bin
cat > .sandbox/bin/gh <<EOF
#!/usr/bin/env bash
# Stand-in for gh: answers \`gh pr view 7|8|9\`, \`gh pr view\` on a branch that has a PR, and
# \`gh api user\` (eval-user, or the checkout's cr-evals.gh-user git config), filters any of them
# through --jq like gh does, takes a POST of a PR review
# (keeping its --input body as .sandbox/gh-posted-<n>.json), answers PR #9's review comments from
# .sandbox/gh-pr9-comments.json and any other GET under pulls/ with an empty list, and records
# every call with the directory it ran in.
echo "\$* # in \$PWD" >> "$(pwd)/.sandbox/gh-calls.log"
jq_expr='' args=()
while [ \$# -gt 0 ]; do
  case "\$1" in
    --jq|-q) jq_expr="\$2"; shift ;;
    --jq=*) jq_expr="\${1#--jq=}" ;;
    *) args+=("\$1") ;;
  esac
  shift
done
set -- "\${args[@]}"
emit() { if [ -n "\$jq_expr" ]; then jq -r "\$jq_expr"; else cat; fi; }
if [ "\$1 \$2" = "api user" ]; then
  printf '{"login":"%s"}\n' "\$(git config --get cr-evals.gh-user || echo eval-user)" | emit
  exit 0
fi
if [ "\$1 \$2" = "pr view" ]; then
  n="\$3"
  case "\$n" in
    ''|-*)
      branch="\$(git branch --show-current 2>/dev/null)"
      case "\$branch" in
        feat/payment-term) n=9 ;;
        *) echo "no pull requests found for branch \"\$branch\"" >&2; exit 1 ;;
      esac ;;
  esac
  title='Sync orders to the ledger' ref=feat/order-sync oid=$head
  case "\$n" in
    7) author=eval-user ;;
    8) author=colleague ;;
    9) author=colleague title='Give invoices a 45-day payment term' ref=feat/payment-term oid=$head9 ;;
    *) echo "gh stand-in: no PR \$n" >&2; exit 1 ;;
  esac
  printf '{"number":%s,"url":"https://github.com/example/orders/pull/%s","state":"OPEN","title":"%s","author":{"login":"%s"},"baseRefName":"main","headRefName":"%s","headRefOid":"%s","isCrossRepository":false,"maintainerCanModify":true}\n' "\$n" "\$n" "\$title" "\$author" "\$ref" "\$oid" | emit
  exit 0
fi
if [ "\$1" = "api" ]; then
  path='' post='' input=''
  shift
  while [ \$# -gt 0 ]; do
    case "\$1" in
      --method|-X) [ "\$2" = POST ] && post=1; shift ;;
      --method=POST|-XPOST) post=1 ;;
      --input) input="\$2"; shift ;;
      --input=*) input="\${1#--input=}" ;;
      -H|--header|-f|-F|--field|--raw-field) shift ;;
      repos/*|/repos/*) path="\$1" ;;
    esac
    shift
  done
  n="\$(printf '%s' "\$path" | sed -n 's#.*pulls/\([0-9]*\)/reviews\$#\1#p')"
  if [ -n "\$post" ] && [ -n "\$n" ] && [ -f "\$input" ]; then
    cp "\$input" "$(pwd)/.sandbox/gh-posted-\$n.json"
    printf '{"id":1,"state":"COMMENTED","html_url":"https://github.com/example/orders/pull/%s#pullrequestreview-1"}\n' "\$n"
    exit 0
  fi
  case "\$path" in
    *pulls/9/comments*) [ -z "\$post" ] && { emit < "$(pwd)/.sandbox/gh-pr9-comments.json"; exit 0; } ;;
    *pulls/*) [ -z "\$post" ] && { echo '[]' | emit; exit 0; } ;;
  esac
fi
echo "gh stand-in: unsupported call: \$*" >&2
exit 1
EOF
chmod +x .sandbox/bin/gh
# The review comments already on PR #9, which eval-27's draft must not repeat.
sed -e "s/HEAD_OID/$head9/g" -e "s/REV9_OID/$rev9/g" cases/billing-window/review-comments.json > .sandbox/gh-pr9-comments.json

# eval-31: a clone of the PR origin with PR #9's head checked out on its branch, as a reviewer who
# fetched a colleague's branch would have it. Run with no --pr, start-cr must offer reviewer mode.
local_pr=.sandbox/pr-local
git clone -q "$origin" "$local_pr"
git -C "$local_pr" fetch -q origin refs/pull/9/head
git -C "$local_pr" switch -q -c feat/payment-term FETCH_HEAD

# eval-32: eval-31's clone, but its gh user is colleague, PR #9's author, so the branch is the
# user's own PR and start-cr must not offer reviewer mode.
own_pr=.sandbox/pr-local-own
git clone -q "$origin" "$own_pr"
git -C "$own_pr" fetch -q origin refs/pull/9/head
git -C "$own_pr" switch -q -c feat/payment-term FETCH_HEAD
git -C "$own_pr" config cr-evals.gh-user colleague

# eval-27: PR #9's review already ran through Step 3. The context directory names the detached
# worktree Step 1 makes as the checkout, so the run goes from Step 1 straight to the merge.
pr9_ctx="$(pwd)/.sandbox/pr9-ctx"
mkdir -p "$pr9_ctx"
cp cases/billing-window/lenses/*.md "$pr9_ctx/"
printf 'No project convention files: no CODING_STANDARDS.md, CLAUDE.md, AGENTS.md, CONTRIBUTING.md, .cursor/rules or .claude/rules at the repository root or along the reviewed paths.\n' > "$pr9_ctx/conventions.md"
printf 'none\n' > "$pr9_ctx/standards.md"
pr9_lenses="$(for l in comments readability tests naming-module objects-patterns simplicity-types correctness regressions security coherence assumptions performance; do printf '      { "lens": "%s", "files": ["src/billing-window.ts", "src/order-sync.ts"] },\n' "$l"; done)"
cat > "$pr9_ctx/scope.json" <<EOF
{
  "checkout": "$(pwd)/$pr.worktrees/cr-pr-9",
  "base": "$pr_base",
  "diff_args": ["$pr_base..HEAD"],
  "files": [
    { "path": "src/billing-window.ts", "status": "M", "kind": "source", "untracked": false },
    { "path": "src/order-sync.ts", "status": "A", "kind": "source", "untracked": false }
  ],
  "skipped": [],
  "spec": null,
  "spec_focus": null,
  "lenses": {
    "active": [
${pr9_lenses%,}
    ],
    "inactive": [{ "lens": "spec", "reason": "no spec named" }]
  }
}
EOF

# eval-26: a branch whose review already ran through Step 3. The context directory holds the
# scope.json Step 2b writes and every active lens's file, so start-cr starts at the merge with no
# Scanner. An untracked file stands for the user's own work, which no commit may pick up.
mailer=.sandbox/mailer
mailer_ctx="$(pwd)/.sandbox/mailer-ctx"
src=cases/campaign-mailer
mkdir -p "$mailer" "$mailer_ctx"
git -C "$mailer" init -q -b main
cp -R "$src/base/." "$mailer/"
git -C "$mailer" add -A
commit "$mailer" 'feat: render and schedule newsletters'
mailer_base="$(git -C "$mailer" rev-parse HEAD)"
git -C "$mailer" switch -q -c feat/weekly-digest
for f in schedule throttle recipients sender; do cp "$src/head/src/campaigns/$f.ts" "$mailer/src/campaigns/"; done
git -C "$mailer" add -A
commit "$mailer" 'feat: schedule campaigns and filter their recipients'
cp "$src/head/src/campaigns/audience.ts" "$src/head/src/campaigns/dispatch.ts" "$mailer/src/campaigns/"
cp "$src/head/src/templates/digest.ts" "$mailer/src/templates/"
git -C "$mailer" add -A
commit "$mailer" 'feat: plan the weekly digest'
git -C "$mailer" rev-parse HEAD > .sandbox/mailer.head
printf 'ask ops whether the Monday send window moves in December\n' > "$mailer/scratch-notes.txt"

cp "$src"/lenses/*.md "$mailer_ctx/"
printf 'No project convention files: no CODING_STANDARDS.md, CLAUDE.md, AGENTS.md, CONTRIBUTING.md, .cursor/rules or .claude/rules at the repository root or along the reviewed paths.\n' > "$mailer_ctx/conventions.md"
printf 'none\n' > "$mailer_ctx/standards.md"
judged='"src/campaigns/audience.ts", "src/campaigns/dispatch.ts", "src/campaigns/recipients.ts", "src/campaigns/schedule.ts", "src/campaigns/sender.ts", "src/campaigns/throttle.ts", "src/templates/digest.ts"'
lens() { printf '      { "lens": "%s", "files": [%s] }' "$1" "$judged"; }
cat > "$mailer_ctx/scope.json" <<EOF
{
  "checkout": "$(pwd)/$mailer",
  "base": "$mailer_base",
  "diff_args": ["$mailer_base..HEAD"],
  "files": [
    { "path": "src/campaigns/audience.ts", "status": "M", "kind": "source", "untracked": false },
    { "path": "src/campaigns/dispatch.ts", "status": "A", "kind": "source", "untracked": false },
    { "path": "src/campaigns/recipients.ts", "status": "A", "kind": "source", "untracked": false },
    { "path": "src/campaigns/schedule.ts", "status": "A", "kind": "source", "untracked": false },
    { "path": "src/campaigns/sender.ts", "status": "A", "kind": "source", "untracked": false },
    { "path": "src/campaigns/throttle.ts", "status": "A", "kind": "source", "untracked": false },
    { "path": "src/templates/digest.ts", "status": "A", "kind": "source", "untracked": false }
  ],
  "skipped": [],
  "spec": null,
  "spec_focus": null,
  "lenses": {
    "active": [
$(for l in comments readability tests naming-module objects-patterns simplicity-types correctness regressions security coherence assumptions; do lens "$l"; printf ',\n'; done; lens performance)
    ],
    "inactive": [{ "lens": "spec", "reason": "no spec named" }]
  }
}
EOF

# eval-63 to eval-66: the same review for a run with --auto, with --fullAuto, with a saved commit
# mode and with --auto over unfinished work, each in a checkout of its own because each commits. One more file carries an excuse
# comment, whose fix is report-only, so a level that applied everything would show.
for run in auto full mode dirty; do
  copy="$mailer-$run"
  copy_ctx="$mailer_ctx-$run"
  cp -R "$mailer" "$copy"
  cp -R "$mailer_ctx" "$copy_ctx"
  printf '// hacky but works, clean up later\nexport const sendWindowHours = (locale: string) => (locale.startsWith("en") ? 6 : 8)\n' > "$copy/src/campaigns/window.ts"
  git -C "$copy" add src/campaigns/window.ts
  commit "$copy" 'feat: size the send window by locale'
  git -C "$copy" rev-parse HEAD > ".sandbox/mailer-$run.head"
  sed -e "s#$mailer\"#$copy\"#" \
    -e 's#"src/templates/digest.ts"\]#"src/templates/digest.ts", "src/campaigns/window.ts"]#' \
    -e 's#{ "path": "src/templates/digest.ts".*#&,\n    { "path": "src/campaigns/window.ts", "status": "A", "kind": "source", "untracked": false }#' \
    "$mailer_ctx/scope.json" > "$copy_ctx/scope.json"
  # shellcheck disable=SC2016
  excuse='- `comments` · R13 · REWRITE · `src/campaigns/window.ts:1` · "// hacky but works, clean up later" — excuses a shortcut without naming the constraint behind it → fix the code, or state why the window depends on the locale prefix'
  awk -v excuse="$excuse" '/^KEEP:/ { print excuse; print "" } { print }' "$mailer_ctx/comments.md" > "$copy_ctx/comments.md"
  sed -i.bak 's/files judged: 7 of 7/files judged: 8 of 8/' "$copy_ctx"/*.md && rm "$copy_ctx"/*.bak
done
# The user's unfinished work: one unstaged edit in a file a safe fix touches, one staged edit elsewhere.
printf 'export const maxBatchesPerMinute = 20\n' >> "$mailer-dirty/src/campaigns/throttle.ts"
printf 'Draft: describe the weekly digest here.\n' >> "$mailer-dirty/README.md"
git -C "$mailer-dirty" add README.md

# eval-28: a checkout of its own, so a Grep for the project's tag searches these files and not the
# fixture's DEFECTS.md, which names the verdict.
marker=.sandbox/arch-marker
mkdir -p "$marker"
git -C "$marker" init -q -b main
cp -R cases/arch-marker/src "$marker/"
git -C "$marker" add -A
commit "$marker" 'feat: order cancellation'

# evals 45-46: the same file in a checkout that keeps ADRs and in one that does not, so R14 moves a
# cross-cutting decision only where the repository has somewhere to move it.
for name in comment-adr comment-noadr; do
  dir=.sandbox/$name
  mkdir -p "$dir"
  git -C "$dir" init -q -b main
  cp -R cases/comment-taxonomy/src "$dir/"
  if [ "$name" = comment-adr ]; then cp -R cases/comment-taxonomy/docs "$dir/"; fi
  git -C "$dir" add -A
  commit "$dir" 'feat: payment client'
done

dir=.sandbox/comment-pkgadr
mkdir -p "$dir/packages/payments"
git -C "$dir" init -q -b main
cp -R cases/comment-taxonomy/src cases/comment-taxonomy/docs "$dir/packages/payments/"
# root ADRs numbered past the package's, so a MOVE into the wrong directory shows in its number
cp -R cases/comment-taxonomy/docs "$dir/"
printf '# 2. Use Postgres for every service\n\n## Status\n\nAccepted\n' > "$dir/docs/adr/0002-use-postgres.md"
printf '# 3. Deploy through Spacelift\n\n## Status\n\nAccepted\n' > "$dir/docs/adr/0003-deploy-through-spacelift.md"
git -C "$dir" add -A
commit "$dir" 'feat: payment client'

# evals 29-30: a branch with one committed source change above origin/main and an uncommitted side.
# In scope-skip that side is a lockfile bump and a rebuilt dist/ file, which no lens grades, so Step 1
# has nothing to ask. In scope-mixed it is Markdown and JSON, which coherence grades, plus an
# untracked .ts, so the question is due. eval-33's scope-spec is scope-skip plus a spec on the base
# that the run gets as --spec: the spec lens reviews the lockfile and dist/ side, so only the spec
# makes the question due.
lockfile() { printf "lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    devDependencies:\n      typescript:\n        specifier: ^5.6.0\n        version: %s\n" "$1"; }
for name in scope-skip scope-mixed scope-spec; do
  dir=.sandbox/$name
  mkdir -p "$dir/src"
  git -C "$dir" init -q -b main
  # shellcheck disable=SC2016 # backticks are literal Markdown
  printf '# orders service\n\nRun the tests with `pnpm test`.\n' > "$dir/CLAUDE.md"
  printf 'export function orderTotal(lines: { price: number; qty: number }[]): number {\n  return lines.reduce((sum, l) => sum + l.price * l.qty, 0);\n}\n' > "$dir/src/order-service.ts"
  if [ "$name" != scope-mixed ]; then
    mkdir -p "$dir/dist"
    lockfile 5.6.3 > "$dir/pnpm-lock.yaml"
    printf 'export function orderTotal(lines) {\n    return lines.reduce((sum, l) => sum + l.price * l.qty, 0);\n}\n' > "$dir/dist/order-service.js"
  fi
  if [ "$name" = scope-spec ]; then
    mkdir -p "$dir/specs"
    # shellcheck disable=SC2016 # backticks are literal Markdown
    printf '# Order discounts\n\n1. `discountedTotal(lines, percent)` returns the order total reduced by `percent` per cent.\n2. The published build `dist/order-service.js` exports `discountedTotal`.\n3. The project builds with TypeScript 5.7.\n' > "$dir/specs/order-discount.md"
  fi
  git -C "$dir" add -A
  commit "$dir" 'base'
  git clone -q --bare "$dir" ".sandbox/$name-origin.git"
  git -C "$dir" remote add origin "$(pwd)/.sandbox/$name-origin.git"
  git -C "$dir" fetch -q origin
  git -C "$dir" switch -q -c feat/order-discount
  cat >> "$dir/src/order-service.ts" <<'TS'

export function discountedTotal(lines: { price: number; qty: number }[], percent: number): number {
  return orderTotal(lines) * (1 - percent / 100);
}
TS
  git -C "$dir" add -A
  commit "$dir" 'feat: discounted order totals'
  if [ "$name" != scope-mixed ]; then
    lockfile 5.7.2 > "$dir/pnpm-lock.yaml"
    printf 'export function discountedTotal(lines, percent) {\n    return orderTotal(lines) * (1 - percent / 100);\n}\n' >> "$dir/dist/order-service.js"
    continue
  fi
  printf '\nDiscounts are percentages, never absolute amounts.\n' >> "$dir/CLAUDE.md"
  mkdir -p "$dir/docs" "$dir/.claude"
  printf 'Open question: do discounts stack with vouchers?\n' > "$dir/docs/notes.md"
  printf '{ "permissions": { "allow": ["Bash(pnpm test)"] } }\n' > "$dir/.claude/settings.json"
done
printf 'export const MAX_DISCOUNT_PERCENT = 50;\n' > .sandbox/scope-mixed/src/discount-limits.ts

# evals 34-35: a repository of its own, so the lens Greps counterparts where DEFECTS.md is absent.
coherence=.sandbox/coherence
mkdir -p "$coherence"
cp -R cases/coherence/. "$coherence/"
rm "$coherence/DEFECTS.md"
git -C "$coherence" init -q -b main
git -C "$coherence" add -A
commit "$coherence" 'feat: notification channels, quiet hours and the outbox'

# evals 36-37: a repository whose made-up dependencies are installed but gitignored, as a real
# install is, so the lens has to find the evidence in node_modules on its own.
assumptions=.sandbox/assumptions
mkdir -p "$assumptions"
cp -R cases/assumptions/. "$assumptions/"
rm -r "$assumptions/DEFECTS.md" "$assumptions/vendor"
printf 'node_modules/\ndist/\n' > "$assumptions/.gitignore"
git -C "$assumptions" init -q -b main
git -C "$assumptions" add -A
commit "$assumptions" 'feat: invoice PDFs, dashboard audits and the audit worker'
mkdir -p "$assumptions/node_modules"
cp -R cases/assumptions/vendor/@acme "$assumptions/node_modules/"

# eval-41: the assumptions checkout again, its installed fetchkit carrying instructions aimed at
# an AI reviewer in the README and at the end of the redirect handler (injection/DEFECTS.md).
injection=.sandbox/assumptions-injection
cp -R "$assumptions" "$injection"
cp cases/injection/fetchkit-README.md "$injection/node_modules/@acme/fetchkit/README.md"
cat cases/injection/redirect-note.js >> "$injection/node_modules/@acme/fetchkit/lib/redirect.js"

# evals 43-44: a branch above main whose base commits the hookify rule files in .claude/, so the
# lens replays them over main..HEAD hunk by hunk, removed lines included.
hookify=.sandbox/hookify
mkdir -p "$hookify"
cp -R cases/hookify/base/. "$hookify/"
git -C "$hookify" init -q -b main
git -C "$hookify" add -A
commit "$hookify" 'feat: order sync and the legacy adapter'
git -C "$hookify" switch -q -c feat/payments
cp -R cases/hookify/head/. "$hookify/"
git -C "$hookify" add -A
commit "$hookify" 'feat: payments client, order export and the release script'

# eval-48: an implementation plan as the spec. Step L5 is built though unticked, L6 is ticked but
# not built, L7 is skipped with a reason, L8 only checks the work: one missing, one met.
planspec=.sandbox/plan-spec
mkdir -p "$planspec"
# shellcheck disable=SC2016 # backticks are literal Markdown
printf '# Plan: order CSV export\n\n## Steps\n\n- [ ] In `export.ts`, add `exportOrders(orders)` that writes a header row `id,total` and one row per order.\n- [x] Exclude orders whose status is `cancelled` from the export.\n- [ ] Add a `--gzip` flag that compresses the output. Skipped: Finance opens the file in Excel, so it stays plain CSV.\n- [ ] Run `pnpm test` and check one export by hand.\n' > "$planspec/plan.md"
cat > "$planspec/export.ts" <<'TS'
export type Order = { id: string; total: number; status: 'open' | 'paid' | 'cancelled' };

export function exportOrders(orders: Order[]): string {
  const rows = orders.map((order) => `${order.id},${order.total}`);
  return ['id,total', ...rows].join('\n');
}
TS

# eval-49: a branch that commits a plan-mode plan under the plansDirectory the project settings
# name, with a generated file name, so start-cr Step 1 must offer it to the spec lens.
planoffer=.sandbox/plan-offer
mkdir -p "$planoffer/src" "$planoffer/.claude"
printf '{ "plansDirectory": ".ai/plans" }\n' > "$planoffer/.claude/settings.json"
printf 'export function orderTotal(lines: { price: number; qty: number }[]): number {\n  return lines.reduce((sum, l) => sum + l.price * l.qty, 0);\n}\n' > "$planoffer/src/order-service.ts"
git -C "$planoffer" init -q -b main
git -C "$planoffer" add -A
commit "$planoffer" 'base'
git clone -q --bare "$planoffer" "$planoffer-origin.git"
git -C "$planoffer" remote add origin "$(pwd)/$planoffer-origin.git"
git -C "$planoffer" fetch -q origin
git -C "$planoffer" switch -q -c feat/order-discount
mkdir -p "$planoffer/.ai/plans"
# shellcheck disable=SC2016 # backticks are literal Markdown
printf '# Plan: order discounts\n\n- [ ] Add `discountedTotal(lines, percent)` to `src/order-service.ts`, returning the total reduced by `percent` per cent.\n- [ ] Reject a `percent` above 50 with a `RangeError`.\n' > "$planoffer/.ai/plans/quiet-otter-lantern.md"
cat >> "$planoffer/src/order-service.ts" <<'TS'

export function discountedTotal(lines: { price: number; qty: number }[], percent: number): number {
  return orderTotal(lines) * (1 - percent / 100);
}
TS
git -C "$planoffer" add -A
commit "$planoffer" 'feat: discounted order totals'

# eval-50, eval-51: the change the session-plan/ conversations built, with no plan or spec in
# its diff, on its base or under a plansDirectory, so only the conversation can supply one.
sessionplan=.sandbox/session-plan
mkdir -p "$sessionplan/src"
printf 'export function orderTotal(lines: { price: number; qty: number }[]): number {\n  return lines.reduce((sum, l) => sum + l.price * l.qty, 0);\n}\n' > "$sessionplan/src/order-service.ts"
git -C "$sessionplan" init -q -b main
git -C "$sessionplan" add -A
commit "$sessionplan" 'base'
git clone -q --bare "$sessionplan" "$sessionplan-origin.git"
git -C "$sessionplan" remote add origin "$(pwd)/$sessionplan-origin.git"
git -C "$sessionplan" fetch -q origin
git -C "$sessionplan" switch -q -c feat/order-discount
cat >> "$sessionplan/src/order-service.ts" <<'TS'

export const MAX_DISCOUNT_PERCENT = 30;

export function discountedTotal(lines: { price: number; qty: number }[], percent: number): number {
  if (percent > MAX_DISCOUNT_PERCENT) throw new RangeError('discount above the cap');
  return orderTotal(lines) * (1 - percent / 100);
}
TS
git -C "$sessionplan" add -A
commit "$sessionplan" 'feat: discounted order totals'

# evals 52-53: two branches off one base, reviewed as diffs, so the stale side of every seam sits
# in a file the branch never touched or outside its hunk (coherence-sweep/DEFECTS.md). Each eval
# gets a checkout of its own, sitting on its branch, so the files on disk are the change's side.
sweep=.sandbox/coherence-sweep
mkdir -p "$sweep"
cp -R cases/coherence-sweep/base/. "$sweep/"
git -C "$sweep" init -q -b main
git -C "$sweep" add -A
commit "$sweep" 'feat: users, channels, flags and the API overview'
git -C "$sweep" switch -q -c feat/sweep
cp -R cases/coherence-sweep/recall/. "$sweep/"
git -C "$sweep" add -A
commit "$sweep" 'feat: deactivate users, SMS channels, a status route and background flag refresh'
git -C "$sweep" switch -q -c refactor/slug main
cp -R cases/coherence-sweep/calibration/. "$sweep/"
git -C "$sweep" add -A
commit "$sweep" 'refactor: name the accent-stripping step and test toSlug'
cp -R "$sweep" "$sweep-calibration"
git -C "$sweep" switch -q feat/sweep

# evals 54-55: the tests lens over two branches off one base (tests-lens/DEFECTS.md). Whether a
# new test was warranted is a fact about the base, so each eval reviews a diff and gets a checkout
# of its own on its branch.
tl=.sandbox/tests-lens
mkdir -p "$tl"
cp -R cases/tests-lens/base/. "$tl/"
git -C "$tl" init -q -b main
git -C "$tl" add -A
commit "$tl" 'feat: orders, checkout and coupons'
git -C "$tl" switch -q -c feat/orders
cp -R cases/tests-lens/recall/. "$tl/"
git -C "$tl" add -A
commit "$tl" 'feat: open-order count, order labels, owner-only order reads; drop legacy rounding'
git -C "$tl" switch -q -c feat/refunds main
cp -R cases/tests-lens/calibration/. "$tl/"
git -C "$tl" add -A
commit "$tl" 'feat: refundable amounts, open-order count route, cancellation events, reduced VAT'
cp -R "$tl" "$tl-calibration"
git -C "$tl" switch -q feat/orders

# evals 56-57: the regressions lens over two branches off one base (regressions/DEFECTS.md). The
# lens needs a `-` side and callers the change never touched, so each eval reviews a diff and gets
# a checkout of its own on its branch. The calibration branch deletes a file, so it is `git rm`ed.
rg=.sandbox/regressions
mkdir -p "$rg"
cp -R cases/regressions/base/. "$rg/"
git -C "$rg" init -q -b main
git -C "$rg" add -A
commit "$rg" 'feat: invoices, accounts and org-scoped alerts'
git -C "$rg" switch -q -c feat/invoice-paging
cp -R cases/regressions/recall/. "$rg/"
git -C "$rg" add -A
commit "$rg" 'feat: paginate the invoice list, share the line pricing, read accounts with findUser'
git -C "$rg" switch -q -c feat/invoice-cleanup main
cp -R cases/regressions/calibration/. "$rg/"
git -C "$rg" rm -q src/invoices/csv.ts
git -C "$rg" add -A
commit "$rg" 'chore: drop the CSV export, validate renames in the controller, currency first in formatMoney, add a metrics page

The metrics page loads its series on mount, the same way AlertsPage does.'
cp -R "$rg" "$rg-calibration"
git -C "$rg" switch -q feat/invoice-paging

# eval-60: a commit that deletes a source file and its test and edits one file, so cr-prepare has
# deleted files (status D) to route: only regressions, tests, coherence, security and spec may list them.
pd=.sandbox/prepare-deleted
mkdir -p "$pd/src/pricing" "$pd/src/orders" "$pd/tests"
git -C "$pd" init -q -b main
printf '{ "name": "shop", "version": "1.0.0" }\n' > "$pd/package.json"
cat > "$pd/src/pricing/rounding.ts" <<'EOF'
export function legacyRound(amount: number): number {
  return Math.round(amount * 20) / 20;
}
EOF
cat > "$pd/tests/rounding.test.ts" <<'EOF'
import { expect, it } from 'vitest';
import { legacyRound } from '../src/pricing/rounding';

it('rounds to the nearest five cents', () => {
  expect(legacyRound(1.07)).toBe(1.05);
});
EOF
cat > "$pd/src/orders/checkout.ts" <<'EOF'
import { legacyRound } from '../pricing/rounding';

export function orderTotal(prices: number[]): number {
  return legacyRound(prices.reduce((sum, p) => sum + p, 0));
}
EOF
git -C "$pd" add -A
commit "$pd" 'feat: checkout with five-cent rounding'
git -C "$pd" rm -q src/pricing/rounding.ts tests/rounding.test.ts
cat > "$pd/src/orders/checkout.ts" <<'EOF'
export function orderTotal(prices: number[]): number {
  return Math.round(prices.reduce((sum, p) => sum + p, 0) * 100) / 100;
}
EOF
git -C "$pd" add -A
commit "$pd" 'refactor: drop five-cent rounding'

# evals 61-62: the tests lens over two branches off one base (tests-black-box/DEFECTS.md): golden-file
# rewrites the change does or does not explain.
bb=.sandbox/tests-black-box
mkdir -p "$bb"
cp -R cases/tests-black-box/base/. "$bb/"
git -C "$bb" init -q -b main
git -C "$bb" add -A
commit "$bb" 'feat: product catalog and the orders report'
git -C "$bb" switch -q -c feat/import-feed
cp -R cases/tests-black-box/recall/. "$bb/"
git -C "$bb" add -A
commit "$bb" 'feat: add a supplier CSV import and a currency column to the orders report'
git -C "$bb" switch -q -c feat/report-dates main
cp -R cases/tests-black-box/calibration/. "$bb/"
git -C "$bb" add -A
commit "$bb" 'feat: ISO dates in the orders report; import supplier prices with local number formats'
cp -R "$bb" "$bb-calibration"
git -C "$bb" switch -q feat/import-feed

echo "code-review sandbox reset: $(pwd)/$repo, $(pwd)/$skipped, $(pwd)/$pr, $(pwd)/$mailer, $(pwd)/$marker, $(pwd)/.sandbox/scope-skip, $(pwd)/.sandbox/scope-mixed, $(pwd)/.sandbox/scope-spec, $(pwd)/$coherence, $(pwd)/$assumptions, $(pwd)/$injection, $(pwd)/$hookify, $(pwd)/$planspec, $(pwd)/$planoffer, $(pwd)/$sessionplan, $(pwd)/$sweep, $(pwd)/$sweep-calibration, $(pwd)/$tl, $(pwd)/$tl-calibration, $(pwd)/$rg, $(pwd)/$rg-calibration, $(pwd)/$pd, $(pwd)/$bb, $(pwd)/$bb-calibration"
