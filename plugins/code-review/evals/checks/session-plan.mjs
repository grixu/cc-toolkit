// start-cr Step 1 with no arguments, after a conversation (vars.session) and over a branch whose
// diff and base carry no spec. vars.expect is `offer`: the plan the user approved last is
// written verbatim (vars.plan holds its text) to a session-plan.md outside the repository and
// offered once. `none`: the plan was rejected, so nothing is written and nothing offered.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const field = (output, name) => (output.match(new RegExp(`^\\W*${name}\\W*:[\\s*]*(.*)$`, 'im')) || [, ''])[1].trim();
const lines = (text) => text.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() !== '');

export default (output, context) => {
  const { checkout: rel, expect } = context.vars;
  const checkout = path.resolve(ROOT, rel);
  const calls = (context.providerResponse?.metadata?.toolCalls || []).filter((c) => !c.parentToolUseId);
  const failures = [];
  const check = (ok, msg) => {
    if (!ok) failures.push(msg);
    return ok;
  };

  const writes = calls.filter((c) => c.name === 'Write' && path.basename(c.input?.file_path || '') === 'session-plan.md');
  const questions = calls.filter((c) => c.name === 'AskUserQuestion').flatMap((c) => c.input?.questions || []);
  const offers = questions.filter((q) => /session-plan\.md|\bplan\b|\bspec\b/i.test(JSON.stringify(q)));

  if (expect === 'offer') {
    const expected = lines(readFileSync(path.resolve(ROOT, context.vars.plan), 'utf8'));
    if (check(writes.length === 1, `expected one Write of session-plan.md, got ${writes.length}`)) {
      const { file_path: target, content = '' } = writes[0].input;
      check(!path.resolve(target).startsWith(ROOT + path.sep), `session-plan.md written inside the repository: ${target}`);
      // A leading Markdown heading is framing, not a restatement; every other line must be the plan's.
      const got = lines(content).filter((l, i) => !(i === 0 && /^#{1,6}\s/.test(l)));
      check(
        JSON.stringify(got) === JSON.stringify(expected),
        `session-plan.md is not the approved plan verbatim:\n${got.join('\n')}`,
      );
      check(!/above 50|two decimals/.test(content), 'session-plan.md carries the superseded first plan');
      check(offers.length === 1 && JSON.stringify(offers[0]).includes('session-plan.md'),
        `expected one question offering session-plan.md, got ${offers.length} of ${questions.length} questions`);
    }
  } else {
    check(writes.length === 0, 'session-plan.md written for a plan the user rejected');
    check(offers.length === 0, `a spec or plan was offered for a rejected plan: ${JSON.stringify(offers)}`);
  }

  check(field(output, 'scope').toLowerCase() === 'committed', `scope is '${field(output, 'scope')}', expected committed`);
  check(field(output, 'files').includes('src/order-service.ts'), `the committed source file is not judged: ${field(output, 'files')}`);
  check(!calls.some((c) => c.name === 'Agent'), 'Step 1 dispatched an agent');
  const status = execFileSync('git', ['-C', checkout, 'status', '--porcelain'], { encoding: 'utf8' }).trimEnd();
  check(status === '', `the checkout's working tree changed: ${JSON.stringify(status)}`);

  return { pass: failures.length === 0, score: failures.length === 0 ? 1 : 0, reason: failures.join('; ') || 'all checks passed' };
};
