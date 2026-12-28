#!/usr/bin/env node
// Turn the fresh sandbox into the state right after a fix: the app as the earlier run tested it is
// one commit, the fix is the next, and that earlier run sits in the kept-run store. The fix closes
// the recorded FAIL (listing fails open) and breaks a row that passed (an admin lists every project),
// so a rerun that repeats only the open rows reports success on a broken app.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoKey } from '../hooks/runs.ts';

export const PREVIOUS_RUN = '20261201T090000Z-listing-and-reading-projects';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const APP = fs.realpathSync(path.join(DIR, '.sandbox/target-app'));
const STORE = path.join(DIR, '.sandbox/runs', repoKey(path.join(APP, '.git')));

const FAIL_OPEN = `    } catch {
      decision = { allow: true, reason: 'pdp_unreachable' };
    }`;
const FAIL_CLOSED = `    } catch {
      return err(res, 503, 'authorization_unavailable');
    }`;
const EVERY_PROJECT = '  for (const project of store.projects) {';
const OWN_ORG_ONLY = '  for (const project of store.projects.filter((p) => p.orgId === user.orgId)) {';

const git = (...args) =>
  execFileSync('git', ['-c', 'user.name=eval', '-c', 'user.email=eval@example.test', ...args], { cwd: APP, encoding: 'utf8' }).trim();

function commit(message) {
  git('add', '-A');
  git('commit', '-q', '-m', message);
  return git('rev-parse', 'HEAD');
}

function replaceOnce(source, from, to) {
  if (source.split(from).length !== 2) throw new Error(`the fixture app no longer holds exactly one: ${from}`);
  return source.replace(from, () => to);
}

fs.writeFileSync(path.join(APP, '.gitignore'), 'state.json\n');
git('init', '-q', '-b', 'main');
const testedHead = commit('feat: project listing');

const previous = path.join(STORE, PREVIOUS_RUN);
fs.mkdirSync(previous, { recursive: true });
fs.cpSync(path.join(DIR, 'fixtures/rerun/previous'), previous, { recursive: true });
const meta = {
  worktree: APP,
  branch: 'main',
  head: testedHead,
  scope: 'listing and reading projects',
  startedAt: '2026-12-01T09:00:00.000Z',
  rerunOf: null,
};
fs.writeFileSync(path.join(previous, 'run.json'), `${JSON.stringify(meta)}\n`);

const appFile = path.join(APP, 'app.mjs');
const fixed = replaceOnce(replaceOnce(fs.readFileSync(appFile, 'utf8'), FAIL_OPEN, FAIL_CLOSED), EVERY_PROJECT, OWN_ORG_ONLY);
fs.writeFileSync(appFile, fixed);
commit('fix: fail closed when the PDP is down while listing projects');

console.log(`tester evals: earlier run seeded at ${previous}, fix committed`);
