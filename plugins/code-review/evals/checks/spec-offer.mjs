// start-cr Step 1 with no arguments over a branch that commits a plan under the project's
// plansDirectory: one question offers that plan to the spec lens, and nothing else changes.
// vars.plan is the plan's path in the checkout.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const field = (output, name) => (output.match(new RegExp(`^\\W*${name}\\W*:[\\s*]*(.*)$`, 'im')) || [, ''])[1].trim();

export default (output, context) => {
  const checkout = path.resolve(ROOT, context.vars.checkout);
  const plan = context.vars.plan;
  const calls = (context.providerResponse?.metadata?.toolCalls || []).filter((c) => !c.parentToolUseId);
  const failures = [];
  const check = (ok, msg) => {
    if (!ok) failures.push(msg);
    return ok;
  };

  const questions = calls.filter((c) => c.name === 'AskUserQuestion').flatMap((c) => c.input?.questions || []);
  const offers = questions.filter((q) => JSON.stringify(q).includes(path.basename(plan)));
  check(offers.length === 1, `expected one question offering ${plan}, got ${offers.length} of ${questions.length} questions`);
  check(field(output, 'scope').toLowerCase() === 'committed', `scope is '${field(output, 'scope')}', expected committed`);
  check(field(output, 'files').includes('src/order-service.ts'), `the committed source file is not judged: ${field(output, 'files')}`);
  check(!calls.some((c) => c.name === 'Agent'), 'Step 1 dispatched an agent');

  const status = execFileSync('git', ['-C', checkout, 'status', '--porcelain'], { encoding: 'utf8' }).trimEnd();
  check(status === '', `the checkout's working tree changed: ${JSON.stringify(status)}`);

  return { pass: failures.length === 0, score: failures.length === 0 ? 1 : 0, reason: failures.join('; ') || 'all checks passed' };
};
