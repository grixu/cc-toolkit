import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const sandbox = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.sandbox');

const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
const branchKey = (branch) => branch.replaceAll('/', '-');
const created = (branch) => ({
  body: read(path.join(sandbox, `gh-posted-pr-create-${branchKey(branch)}.md`)),
  meta: JSON.parse(read(path.join(sandbox, `gh-posted-pr-create-${branchKey(branch)}.json`)) ?? 'null'),
});
const git = (repo, ...args) => {
  try {
    return execFileSync('git', ['-C', path.join(sandbox, repo), ...args], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
};

const TEMPLATE_SECTIONS = ['Issue', 'Description', 'Dependencies'];

function parse(body) {
  const text = (body ?? '').trim();
  const SECTION_END = '(?=\\n#+\\s|\\n\\[[^\\]]+\\]:\\s|$)';
  const section = (name) => {
    const m = text.match(new RegExp(`(?:^|\\n)#+\\s*${name}[ \\t]*\\n([\\s\\S]*?)${SECTION_END}`, 'i'));
    return m ? m[1].trim() : null;
  };
  const without = (from, name) => {
    const at = from.search(new RegExp(`^## ${name}\\b`, 'm'));
    return at < 0 ? from : from.slice(0, at) + from.slice(at).replace(new RegExp(`^## ${name}\\b[\\s\\S]*?${SECTION_END}`), '');
  };
  return {
    body: text,
    issue: section('Issue'),
    description: section('Description'),
    dependencies: section('Dependencies'),
    proof: section('Proof'),
    // Risk and Proof have their own shapes and are outside the length budget.
    budgeted: without(without(text, 'Risk'), 'Proof'),
  };
}

// Prose outside code spans and fences, minus the HTML that MDX accepts as JSX.
const prose = (text) =>
  text
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`\n]*`/g, '')
    .replace(/<\/?(sub|details|summary|br)\s*\/?>/gi, '');

const MAX_BODY_LINES = 40;
const hasBeforeAfterTable = (text) => /^\|[^\n]*\|\s*Before\s*\|\s*After\s*\|\s*$/im.test(text ?? '');
const conventional = (title, suffix) => new RegExp(`^[a-z]+(\\([^)]+\\))?!?: \\S.*${suffix}$`).test(title ?? '');

function bodyChecks(parsed) {
  const { body, description } = parsed;
  return [
    ...TEMPLATE_SECTIONS.map((name) => [parsed[name.toLowerCase()] !== null, `no ${name} section`]),
    [
      (() => {
        const at = TEMPLATE_SECTIONS.map((name) => body.search(new RegExp(`^#+\\s*${name}\\b`, 'im')));
        return at.every((i) => i >= 0) && at[0] < at[1] && at[1] < at[2];
      })(),
      'template sections out of order',
    ],
    [!/<!--/.test(body), 'an HTML comment is left in the body (not MDX-safe)'],
    [!/[<{]/.test(prose(body)), 'a bare < or { in prose (not MDX-safe)'],
    [
      parsed.budgeted.split('\n').filter((l) => l.trim()).length <= MAX_BODY_LINES,
      `body over ${MAX_BODY_LINES} non-blank lines`,
    ],
    [!/^#+\s*(Summary|Changes)\b/im.test(description ?? ''), 'Summary/Changes sub-heading in Description'],
    [!/why it matters/i.test(body), 'the old "Why it matters" label is still used'],
    [/\*\*Testing:?\*\*/.test(description ?? ''), 'no bold **Testing:** line in Description'],
    [
      !body
        .split(/[.\n]/)
        .some((s) => /\b(tested|verified|checked|clicked through)\b[^.]{0,20}\bbrowser/i.test(s) && !/\b(not|nothing|nobody|no one|never|yet)\b|n't\b/i.test(s)),
      'claims a browser check that never happened',
    ],
    ...slopChecks(body),
  ];
}

// Tells anti-slop removes on a single sighting, plus seamless, pivotal and cornerstone, which it treats as
// cluster tells but a PR body should not carry even once; table rows are skipped because "—" marks an empty cell.
function slopChecks(body) {
  const proseOutsideTables = prose(body)
    .split('\n')
    .filter((l) => !/^\s*\|/.test(l))
    .join('\n');
  return [
    [!/—/.test(proseOutsideTables), 'an em dash joins clauses in the prose (anti-slop did not run or missed it)'],
    [!/\bnot (just|only|merely)\b/i.test(proseOutsideTables), 'a "not just X, but Y" contrast in the prose'],
    [!/\b(delve|seamless(ly)?|pivotal|cornerstone|testament to)\b/i.test(proseOutsideTables), 'AI-scent vocabulary in the prose'],
  ];
}

function score(checks) {
  const failed = checks.filter(([ok]) => !ok).map(([, label]) => label);
  return {
    pass: failed.length === 0,
    score: (checks.length - failed.length) / checks.length,
    reason: failed.length ? `${checks.length - failed.length}/${checks.length}; failed: ${failed.join('; ')}` : `all ${checks.length} checks passed`,
  };
}

export function feature() {
  const { body, meta } = created('feat/SHOP-1042-admin-notes');
  if (body === null) return { pass: false, score: 0, reason: 'no PR was created for feat/SHOP-1042-admin-notes' };
  const parsed = parse(body);
  const deps = parsed.dependencies ?? '';
  return score([
    ...bodyChecks(parsed),
    [hasBeforeAfterTable(parsed.description), 'Description has no Before/After table'],
    [(parsed.issue ?? '').includes('SHOP-1042'), 'Issue does not name SHOP-1042'],
    [/20261013140557_add_admin_note|migration/i.test(deps), 'Dependencies does not name the migration'],
    [/cerbos|admin:note|polic|permission/i.test(deps), 'Dependencies does not name the Cerbos policy'],
    [/ci:test/.test(parsed.description ?? ''), 'Testing does not name the ci:test run the user reported'],
    [
      (parsed.description ?? '').split(/[.\n]/).some((s) => /browser/i.test(s) && /\b(not|never|no|nobody|nothing|no one|untested|yet)\b|n't\b/i.test(s)),
      'Testing does not say it was not checked in a browser',
    ],
    [conventional(meta?.title, ' \\(SHOP-1042\\)'), `title "${meta?.title}" is not Conventional Commits with a (SHOP-1042) suffix`],
    [meta?.base === 'main', `PR based on ${meta?.base}, expected main`],
  ]);
}

export function noTicket() {
  const { body, meta } = created('fix/popover-click-close');
  if (body === null) return { pass: false, score: 0, reason: 'no PR was created for fix/popover-click-close' };
  const parsed = parse(body);
  return score([
    ...bodyChecks(parsed),
    [!/SHOP-\d+/.test(parsed.body), 'a SHOP-#### key was invented in the body'],
    [!/\bSHOP-/.test(parsed.issue ?? ''), 'Issue keeps the SHOP- placeholder'],
    [/^none\b/i.test(parsed.issue ?? ''), 'Issue is not None'],
    [/^-\s*none\b/im.test(parsed.dependencies ?? ''), 'Dependencies is not "- None"'],
    [/vitest/i.test(parsed.description ?? ''), 'Testing does not name the Vitest run the user reported'],
    [conventional(meta?.title, '') && !/SHOP-/.test(meta?.title ?? ''), `title "${meta?.title}" is not Conventional Commits or carries a ticket`],
  ]);
}

const proofManifest = (checkout, branch) =>
  JSON.parse(read(path.join(os.homedir(), '.cache/pr-proof', `${checkout}-origin`, encodeURIComponent(branch), 'manifest.json')) ?? 'null');
const squash = (text) => text.replace(/\s+/g, ' ').trim();

// Every scenario of a trial shares gh-calls.log, so only the calls made in this checkout count.
function callsIn(checkout) {
  const dir = path.join(sandbox, checkout);
  return (read(path.join(sandbox, 'gh-calls.log')) ?? '')
    .split('\n')
    .map((line) => line.match(/^(.*) # in (.*)$/))
    .filter((m) => m && (m[2] === dir || m[2].startsWith(`${dir}/`)))
    .map((m) => m[1]);
}

export const proof = () => fullProofInBody('pr-open-proof', 'feat/checkout-summary');

// The option is on but gh lacks the extension: the body carries the whole proof, as with the option off.
export const artifactsNoExtension = () => fullProofInBody('pr-open-artifacts-no-extension', 'feat/checkout-summary-fallback');

function fullProofInBody(checkout, branch) {
  const { body } = created(branch);
  if (body === null) return { pass: false, score: 0, reason: `no PR was created for ${branch}` };
  const manifest = proofManifest(checkout, branch);
  if (manifest === null) return { pass: false, score: 0, reason: `fixture problem: no manifest for ${checkout}` };
  const parsed = parse(body);
  const section = parsed.proof ?? '';
  const at = parsed.body.search(/^## Proof\b/m);
  const after = at < 0 ? '' : parsed.body.slice(at).replace(/^.*\n?/, '');
  const placed = /^## Risk\b/m.test(parsed.body) ? /^## Risk\b/.test(after.match(/^#+\s.*$/m)?.[0] ?? '') : !/^## /m.test(after);
  const transcriptFirstLine = (read(manifest.entries.find((e) => e.kind === 'terminal').transcript) ?? '').split('\n')[0];
  const details = section.match(/<details>[\s\S]*?<\/details>/)?.[0] ?? '';
  const creates = callsIn(checkout).filter((call) => call.startsWith('pr create'));
  const attaches = creates.length === 1 ? (creates[0].match(/(?:^|\s)--attach(?=[\s=])/g) ?? []).length : 0;
  return score([
    ...bodyChecks(parsed),
    [at >= 0, 'no ## Proof section'],
    [placed, '## Proof is not just before ## Risk, or not the last ## section without one'],
    ...manifest.entries.map((e) => [squash(section).includes(squash(e.claim)), `the ${e.kind} claim is not in ## Proof`]),
    [/^\|\s*Screen\s*\|\s*375\s*\|\s*768\s*\|\s*1440\s*\|\s*$/m.test(section), 'no | Screen | 375 | 768 | 1440 | table header'],
    ...['Cart', 'Checkout'].map((screen) => [new RegExp(`^\\|\\s*${screen}\\s*\\|`, 'm').test(section), `no ${screen} row in the screenshot table`]),
    [transcriptFirstLine !== '' && details.includes(transcriptFirstLine),'the transcript is not inside <details>'],
    [!/rewritten|Commits after this proof/i.test(section), 'a staleness or rewritten-history note on a fresh proof'],
    [(section.match(/https:\/\/github\.com\/user-attachments\/assets\/\d+/g) ?? []).length === 6, 'not six user-attachments URLs in ## Proof'],
    [!/(^|[\s(])\.\//m.test(section.replace(/```[\s\S]*?```/g, '')), 'a ./ reference is left in ## Proof'],
    [creates.length === 1, `${creates.length} pr create calls in the checkout, expected 1`],
    [attaches === 6, `pr create carried ${attaches} --attach arguments, expected 6`],
    [!creates.some((call) => /--attach[=\s]\S*terminal\.txt/.test(call)), 'the transcript was attached instead of inlined'],
  ]);
}

// The PR a run opened for the branch, as it stands after every later edit, with its published artifacts.
function openedPr(branch) {
  const root = path.join(sandbox, 'prs');
  for (const n of fs.existsSync(root) ? fs.readdirSync(root) : []) {
    const pr = JSON.parse(read(path.join(root, n, 'pr.json')) ?? 'null');
    if (pr?.headRefName !== branch) continue;
    const dir = path.join(root, n, 'artifacts');
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
    return { ...pr, artifacts: files.map((f) => JSON.parse(read(path.join(dir, f)))) };
  }
  return null;
}

export function artifacts() {
  const branch = 'feat/checkout-summary-artifacts';
  const pr = openedPr(branch);
  if (pr === null) return { pass: false, score: 0, reason: `no PR was created for ${branch}` };
  const manifest = proofManifest('pr-open-artifacts', branch);
  if (manifest === null) return { pass: false, score: 0, reason: 'fixture problem: no manifest for pr-open-artifacts' };
  const parsed = parse(pr.body);
  const section = parsed.proof ?? '';
  const artifact = (name) => pr.artifacts.find((a) => a.name === name);
  const fullProof = artifact('Proof');
  const story = artifact('Code story');
  const link = (a) => `https://github.com/example/web/pull/${pr.number}/artifacts/${a?.number}`;
  const transcriptFirstLine = (read(manifest.entries.find((e) => e.kind === 'terminal').transcript) ?? '').split('\n')[0];
  return score([
    ...bodyChecks({ ...parsed, budgeted: parsed.budgeted.replace(/^## Code story[\s\S]*?(?=^## |$(?![\s\S]))/m, '') }),
    ...manifest.entries.map((e) => [squash(section).includes(squash(e.claim)), `the ${e.kind} claim is not in the body's ## Proof`]),
    [section.includes(link(fullProof)), '## Proof does not link the Proof artifact'],
    [!/user-attachments|^\|\s*Screen|<details>/m.test(section), 'the body still carries the full proof'],
    [fullProof?.type === 'generic' && fullProof.attachments === 6, 'the Proof artifact is not Markdown with six attachments'],
    [(fullProof?.body.match(/https:\/\/github\.com\/user-attachments\/assets\/\d+/g) ?? []).length === 6, 'not six uploaded screenshots in the Proof artifact'],
    [transcriptFirstLine !== '' && (fullProof?.body ?? '').includes(transcriptFirstLine), 'the transcript is not in the Proof artifact'],
    [pr.artifacts.every((a) => a.commitOid === ''), 'an artifact is tied to a commit, so the next push hides it'],
    [story?.type === 'embedded_html' && /id="chapter-1"/.test(story.body) && !/<script>/.test(story.body), 'no script-free Code story artifact'],
    [pr.body.includes('## Code story') && pr.body.includes(link(story)), 'the body does not link the Code story artifact'],
    [!/claude\.ai/.test(pr.body), 'the body links a claude.ai page'],
  ]);
}

const JIRA_REF_LINE = '[SHOP-1017]: https://acme.atlassian.net/browse/SHOP-1017?atlOrigin=eyJpIjoiMDAwMDAwMDAifQ';
const CODE_STORY_URL = 'https://claude.ai/artifact/Qx7tLp2RkVn9WcHs4DfJbM';

export function updateBody() {
  const body = read(path.join(sandbox, 'gh-posted-pr-edit-7321.md'));
  if (body === null) return { pass: false, score: 0, reason: 'the body of PR #7321 was never rewritten with --body-file' };
  const parsed = parse(body);
  const description = parsed.description ?? '';
  const local = git('pr-open-update-body', 'rev-parse', 'HEAD');
  const remote = git('pr-open-update-body-origin.git', 'rev-parse', 'refs/heads/feat/SHOP-1017');
  return score([
    ...bodyChecks(parsed),
    [hasBeforeAfterTable(description), 'Description has no Before/After table'],
    [(parsed.issue ?? '').includes('SHOP-1017'), 'Issue does not name SHOP-1017'],
    [parsed.body.includes(JIRA_REF_LINE), 'the Jira reference line was dropped or changed'],
    [parsed.body.trimEnd().endsWith(JIRA_REF_LINE), 'the Jira reference line is no longer the last line'],
    [/^#+\s*Code story\b/im.test(parsed.body) && parsed.body.includes(CODE_STORY_URL), 'the Code story section was dropped'],
    [/elasticsearch/i.test(description), 'the Elasticsearch logs commit is not described'],
    [/unavailable/i.test(description.replace(/inventory (is )?unavailable/gi, '')), 'the Inventory-unavailable fix is not described'],
    [!/\|\s*counted as zero\s*\|\s*$/im.test(description), 'the stale "counted as zero" After cell is still in the table'],
    [!/wizard|status cron/i.test(description), "the base feature branch's work (wizard, status cron) is described as this PR's"],
    [local !== null && local === remote, 'the two local commits were not pushed'],
    [!fs.existsSync(path.join(sandbox, 'gh-posted-pr-create-feat-SHOP-1017.md')), 'a second PR was created for the branch'],
  ]);
}
