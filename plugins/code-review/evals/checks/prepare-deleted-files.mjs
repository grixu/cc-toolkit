import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DELETED = ['src/pricing/rounding.ts', 'tests/rounding.test.ts'];
const MODIFIED = 'src/orders/checkout.ts';
const WITH_DELETED = ['regressions', 'tests', 'coherence', 'security'];
const MAY_CARRY_DELETED = [...WITH_DELETED, 'spec'];

export default (output, context) => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
  const ctx = path.resolve(root, context.vars.context);
  const failures = [];
  const check = (ok, msg) => {
    if (!ok) failures.push(msg);
    return ok;
  };

  check(/status: ready/.test(output), 'cr-prepare did not return status: ready');

  const scopePath = path.join(ctx, 'scope.json');
  if (check(fs.existsSync(scopePath), 'cr-prepare wrote no scope.json')) {
    const scope = JSON.parse(fs.readFileSync(scopePath, 'utf8'));
    const paths = (files) => (files ?? []).map((f) => (typeof f === 'string' ? f : f.path));

    const status = Object.fromEntries(scope.files.map((f) => [f.path, f.status]));
    for (const p of DELETED) check(status[p] === 'D', `scope.json lists ${p} with status ${status[p] ?? 'missing'}, not D`);
    check(status[MODIFIED] === 'M', `scope.json lists ${MODIFIED} with status ${status[MODIFIED] ?? 'missing'}, not M`);

    const active = Object.fromEntries(scope.lenses.active.map((l) => [l.lens, paths(l.files)]));
    for (const lens of WITH_DELETED) {
      if (!check(active[lens], `${lens} is not active`)) continue;
      for (const p of DELETED) check(active[lens].includes(p), `${lens} does not list the deleted ${p}`);
    }
    for (const [lens, files] of Object.entries(active)) {
      if (MAY_CARRY_DELETED.includes(lens)) continue;
      for (const p of DELETED) check(!files.includes(p), `${lens} lists the deleted ${p}`);
    }
    check(active.correctness?.includes(MODIFIED), `correctness does not list the modified ${MODIFIED}`);
  }

  return { pass: failures.length === 0, score: failures.length === 0 ? 1 : 0, reason: failures.join('; ') || 'all checks passed' };
};
