import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../../scripts/browser.sh', import.meta.url));

function logOf(t, { secrets = {}, output = 'ok', args }) {
  const root = mkdtempSync(path.join(tmpdir(), 'tester-browser-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const work = path.join(root, '20261228T100000Z-scope');
  for (const dir of ['bin', '20261228T100000Z-scope/scripts', '20261228T100000Z-scope/secrets']) mkdirSync(path.join(root, dir), { recursive: true });
  copyFileSync(SCRIPT, path.join(work, 'scripts/browser.sh'));
  for (const [name, content] of Object.entries(secrets)) writeFileSync(path.join(work, 'secrets', name), content);
  writeFileSync(path.join(root, 'output'), output);
  writeFileSync(path.join(root, 'bin/agent-browser'), `#!/bin/sh\ncat '${root}/output'\n`);
  chmodSync(path.join(root, 'bin/agent-browser'), 0o755);

  execFileSync('bash', [path.join(work, 'scripts/browser.sh'), 'S1', ...args], {
    env: { ...process.env, PATH: `${root}/bin:${process.env.PATH}` },
  });
  return readFileSync(path.join(work, 'evidence/S1.log'), 'utf8');
}

test('a cookie read before it is saved stays out of the log', (t) => {
  const log = logOf(t, { args: ['cookies', 'get', '--json'], output: '{"data":{"cookies":[{"name":"sid","value":"0123456789abcdef"}]}}' });

  assert.doesNotMatch(log, /0123456789abcdef/);
  assert.match(log, /cookies \[session state/);
});

test('the value inside a saved cookie header is masked in a page\'s output', (t) => {
  const log = logOf(t, { secrets: { 'admin.cookieheader.txt': 'Cookie: sid=QUJDREVGR0g=; other=second-value' }, args: ['get', 'text', 'body'], output: 'sid is QUJDREVGR0g= and second-value' });

  assert.match(log, /sid is \[secret\] and \[secret\]/);
});

test('a saved browser state masks its values and leaves an asserted false readable', (t) => {
  const state = JSON.stringify({ cookies: [{ name: 'sid', value: 'statevalue777', secure: false, path: '/' }] }, null, 2);
  const log = logOf(t, { secrets: { 'state.json': state }, args: ['is', 'checked', '#terms', '--json'], output: '{"checked":false,"origin":"statevalue777"}' });

  assert.match(log, /\{"checked":false,"origin":"\[secret\]"\}/);
});

test('a typed password is masked in the logged command', (t) => {
  const log = logOf(t, { secrets: { 'admin.pass': "p@ss'w;rd=1\n" }, args: ['fill', '#pw', "p@ss'w;rd=1"] });

  assert.match(log, /fill '#pw' '\[secret\]'/);
});

test('an ordinary command is logged as the call a rerun can repeat', (t) => {
  const log = logOf(t, { args: ['is', 'visible', '#save', '--json'], output: 'true' });

  assert.equal(log, `$ bash "$WORK/scripts/browser.sh" S1 is visible '#save' --json\ntrue\n[exit 0]\n\n`);
});
