import { describe, expect, test as it } from 'claude-code/testing';
import {
  compactionBackend,
  compactSession,
  resolveHookConfig,
  resolveKeys,
  toDecisionRequest,
  toSessionMessages,
} from '../hooks/fast-jev.ts';
import { applyDecisions, decideCall } from '../src/compact.ts';
import { collectToolCalls } from '../src/state.ts';
import type { Message } from '../src/types.ts';

type SessionMessage = Message & { handle?: string };

function message(role: Message['role'], text: string, extra: Partial<SessionMessage> = {}): SessionMessage {
  return { role, text, toolUses: [], ...extra };
}

function call(id: string, tool: string, input: Record<string, unknown>, text: string): SessionMessage {
  return message('assistant', '', {
    toolUses: [{ tool_use_id: id, tool, input, text }],
    handle: `h-${id}`,
  });
}

function result(id: string, text: string, isError = false): SessionMessage {
  return message('user', '', { toolResults: [{ tool_use_id: id, text, isError }], handle: `r-${id}` });
}

const fileA = 'export const a = 1;\n'.repeat(50);

function transcript(): SessionMessage[] {
  return [
    message('user', 'Fix the failing test.', { handle: 'h-0' }),
    call('tool-1', 'Read', { file_path: 'src/a.ts' }, fileA),
    result('tool-1', fileA),
    call('tool-2', 'Bash', { command: 'npm test' }, 'FAIL'),
    result('tool-2', 'FAIL b.test.ts: expected 2 to be 3', true),
    message('assistant', 'Fixing now.', { handle: 'h-5' }),
    message('user', 'go ahead', { handle: 'h-6' }),
  ];
}

function jevFetch(answer: (name: string) => number, bodies: string[] = []) {
  return async (_url: string, init?: { body?: string }) => {
    bodies.push(init?.body ?? '');
    const { questions } = JSON.parse(init?.body ?? '{}') as { questions: Record<string, unknown> };
    const answers = Object.fromEntries(
      Object.keys(questions).map((key) => [key, { type: 'noul', noul: answer(key) }]),
    );
    return { status: 200, ok: true, text: JSON.stringify({ answers }) };
  };
}

describe('hook config', () => {
  it('reads userConfig values and falls back to defaults', () => {
    expect(resolveHookConfig({})).toEqual({ compactAtPercent: 60, minReductionRatio: 0.25, backend: 'auto' });
    expect(
      resolveHookConfig({
        apiKey: 'k',
        geminiApiKey: 'g-k',
        decision_backend: 'gemini',
        keepThreshold: 0.3,
        maxStateTokens: 1000,
        model: 'jev-x',
        goal: 'g',
        compactAtPercent: 'no',
      }),
    ).toEqual({
      backend: 'gemini',
      maxStateTokens: 1000,
      goal: 'g',
      compactAtPercent: 60,
      minReductionRatio: 0.25,
    });
    expect(resolveHookConfig({ decision_backend: 'openai' }).backend).toBe('auto');
  });
});

describe('backend choice', () => {
  it('prefers TypeSafe, the better backend in the eval, under auto and honours a forced backend only when its key is set', () => {
    expect(compactionBackend({ backend: 'auto', apiKey: 't', geminiApiKey: 'g' })).toBe('typesafe');
    expect(compactionBackend({ backend: 'auto', geminiApiKey: 'g' })).toBe('gemini');
    expect(compactionBackend({ backend: 'gemini', apiKey: 't', geminiApiKey: 'g' })).toBe('gemini');
    expect(() => compactionBackend({ backend: 'auto' })).toThrow(/neither TYPESAFE_API_KEY nor GEMINI_DECISIONS_API_KEY/);
    expect(() => compactionBackend({ backend: 'gemini', apiKey: 't' })).toThrow(/GEMINI_DECISIONS_API_KEY/);
    expect(() => compactionBackend({ backend: 'typesafe', geminiApiKey: 'g' })).toThrow(/TYPESAFE_API_KEY/);
  });
});

describe('key lookup', () => {
  const host = (env: Record<string, string>, settingsEnv: Record<string, string> = {}) => ({
    env: { get: async (name: string) => env[name] },
    settings: { read: async () => ({ env: settingsEnv }) },
  });
  it('reads the environment, then settings.json for TypeSafe', async () => {
    const env = { TYPESAFE_API_KEY: 'env-t', GEMINI_DECISIONS_API_KEY: 'env-gd', GEMINI_API_KEY: 'env-g' };
    expect(await resolveKeys(host(env))).toEqual({ apiKey: 'env-t', geminiApiKey: 'env-gd' });
    expect(await resolveKeys(host({ GEMINI_API_KEY: 'env-g' }, { TYPESAFE_API_KEY: 'set-t' }))).toEqual({
      apiKey: 'set-t',
      geminiApiKey: 'env-g',
    });
    expect(await resolveKeys(host({}))).toEqual({ apiKey: undefined, geminiApiKey: undefined });
  });
});

describe('session message mapping', () => {
  it('returns the engine objects for untouched messages and handle-less copies for rebuilt ones', () => {
    const messages = transcript();
    const calls = collectToolCalls(messages, 0);
    const decisions = [
      decideCall(calls[0]!, { keepCall: 0.9, keepResult: 0.1 }),
      decideCall(calls[1]!, { keepCall: 0.9, keepResult: 0.9 }),
    ];
    messages[1]!.toolUses[0]!.text = 'x'.repeat(2000);
    messages[2]!.toolResults![0]!.text = 'x'.repeat(2000);
    const out = toSessionMessages(messages, applyDecisions(messages, decisions, calls, 300));
    expect(out).toHaveLength(messages.length);
    expect(out[0]).toBe(messages[0]);
    expect(out[1]?.handle).toBeUndefined();
    expect(out[1]?.toolUses[0]?.text).toMatch(
      new RegExp(`^${'x'.repeat(300)}\\n\\[fast-jev-compaction truncated 1700 chars`),
    );
    expect(out[2]?.handle).toBeUndefined();
    expect(out[2]?.toolResults?.[0]?.text).toMatch(
      new RegExp(`^${'x'.repeat(300)}\\n\\[fast-jev-compaction truncated 1700 chars`),
    );
    expect(out[2]?.toolResults?.[0]).toMatchObject({ tool_use_id: 'tool-1', isError: false });
    expect(out[3]).toBe(messages[3]);
    expect(out[4]).toBe(messages[4]);
  });

  it('preserves short dropped-result messages and their handles', () => {
    const messages = transcript();
    messages[1]!.toolUses[0]!.text = 'y'.repeat(100);
    messages[2]!.toolResults![0]!.text = 'y'.repeat(100);
    const calls = collectToolCalls(messages, 0);
    const decisions = [
      decideCall(calls[0]!, { keepCall: 0.9, keepResult: 0.1 }),
      decideCall(calls[1]!, { keepCall: 0.9, keepResult: 0.9 }),
    ];
    const out = toSessionMessages(messages, applyDecisions(messages, decisions, calls, 300));
    expect(out[1]).toBe(messages[1]);
    expect(out[2]).toBe(messages[2]);
  });
});

describe('compactSession', () => {
  it('runs the library over the engine fetch and reports the outcome', async () => {
    const bodies: string[] = [];
    const config = { ...resolveHookConfig({ preserveRecentMessages: 1 }), apiKey: 'k' };
    const { result: output, messages } = await compactSession(
      transcript(),
      config,
      jevFetch((name) => (name.endsWith('t2') ? 0.9 : 0.1), bodies),
    );
    expect(bodies).toHaveLength(2);
    expect(JSON.parse(bodies[0]!).model).toBe('jev-1.16.0');
    expect(output.decisions.map((d) => d.action)).toEqual(['drop_result', 'keep']);
    expect(messages.map((m) => m.handle)).toEqual(['h-0', undefined, undefined, 'h-tool-2', 'r-tool-2', 'h-5', 'h-6']);
  });

  it('throws on a missing key and on failed requests', async () => {
    const config = resolveHookConfig({ preserveRecentMessages: 1 });
    await expect(compactSession(transcript(), config, jevFetch(() => 0))).rejects.toThrow(/TYPESAFE_API_KEY/);
    await expect(
      compactSession(transcript(), { ...config, apiKey: 'k' }, async () => ({ status: 500, ok: false, text: 'x' })),
    ).rejects.toThrow(/500/);
  });

  it('asks Gemini Decision the same questions when it is the backend', async () => {
    const requests: { url: string; headers?: Record<string, string>; body: string }[] = [];
    const config = { ...resolveHookConfig({ preserveRecentMessages: 1, decision_backend: 'gemini' }), apiKey: 't', geminiApiKey: 'g' };
    const { result: output } = await compactSession(transcript(), config, async (url, init) => {
      requests.push({ url, headers: init?.headers, body: init?.body ?? '' });
      const { questions } = JSON.parse(init?.body ?? '{}') as { questions: Record<string, unknown> };
      const answers = Object.fromEntries(Object.keys(questions).map((key) => [key, { noul: key.endsWith('t2') ? 0.9 : 0.1 }]));
      return { status: 200, ok: true, text: JSON.stringify({ answers }) };
    });
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/decisions');
    expect(requests[0]!.headers?.['x-goog-api-key']).toBe('g');
    const body = JSON.parse(requests[0]!.body);
    expect(body.model).toBe('gemini-decision-2');
    expect(JSON.parse(body.input).history.length).toBeGreaterThan(0);
    expect(body.questions.call_t1).toMatchObject({ type: 'noul' });
    expect(output.decisions.map((d) => d.action)).toEqual(['drop_result', 'keep']);
  });

  it('turns a Gemini error into a thrown message', async () => {
    const config = { ...resolveHookConfig({ preserveRecentMessages: 1 }), geminiApiKey: 'g' };
    await expect(
      compactSession(transcript(), config, async () => ({ status: 403, ok: false, text: 'denied' })),
    ).rejects.toThrow(/Gemini rejected the API key/);
  });

  it('rejects a question Gemini cannot take in the compaction format', () => {
    expect(() => toDecisionRequest({}, { q: { type: 'score', instructions: 'x', criteria: ['a'] } })).toThrow(/score/);
    expect(toDecisionRequest('s', { q: { type: 'noul', instructions: 'x', criteria: { true: 'y', false: 'n' } } })).toEqual({
      input: { state: 's' },
      questions: { q: { type: 'binary', instructions: 'x', criteria: { yes: 'y', no: 'n' } } },
    });
  });
});

describe('what the user sees', () => {
  const SUMMARY = { messages: [message('user', 'the usual summary')] };

  function session(on, env: Record<string, string>) {
    const seen = { logs: [] as string[], toasts: [] as string[], compactions: 0, status: 200, probability: 0.1 };
    on('env.get', ($, e) => ({ value: env[e.name] }));
    on('settings.read', () => ({ value: {} }));
    on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, percent: 80 }, rateLimits: [] } }));
    on('http.fetch', async ($, e) => {
      const reply = await jevFetch(() => seen.probability)(e.url, { body: e.init?.body ?? e.body });
      return { value: { ...reply, status: seen.status, ok: seen.status === 200 } };
    });
    on('ui.log', ($, e) => {
      seen.logs.push(e.text);
      return { value: undefined };
    });
    on('ui.toast', ($, e) => {
      seen.toasts.push(e.text);
      return { value: undefined };
    });
    on('session.compact', () => {
      seen.compactions += 1;
      return SUMMARY;
    });
    on('turn.complete', () => ({ text: '' }));
    return seen;
  }

  const longTranscript = () => [
    ...transcript(),
    ...Array.from({ length: 6 }, (_, i) => message('assistant', `step ${i}`, { handle: `s-${i}` })),
  ];
  const compactNow = ($, overrides = {}) =>
    $.session.compact({ messages: longTranscript(), trigger: 'manual', ...overrides });
  const endTurn = ($) =>
    $.turn.complete({ turnId: 't', reason: 'answer', answer: 'Done.', durationMs: 0, isAborted: false });

  it('shows one toast and no log when the conversation was trimmed', async ($, on) => {
    const seen = session(on, { TYPESAFE_API_KEY: 'k' });

    await compactNow($);

    expect(seen.toasts).toEqual([expect.stringMatching(/^Context cut by \d+%, no summary needed$/)]);
    expect(seen.logs).toEqual([]);
    expect(seen.compactions).toBe(0);
  });

  it('says the usual summary runs when there is little to remove', async ($, on) => {
    const seen = session(on, { TYPESAFE_API_KEY: 'k' });
    seen.probability = 0.99;

    await compactNow($);

    expect(seen.toasts).toEqual(['Little to remove, using the usual summary']);
    expect(seen.logs).toEqual([]);
    expect(seen.compactions).toBe(1);
  });

  it('logs failing requests once and lets the usual summary run', async ($, on) => {
    const seen = session(on, { TYPESAFE_API_KEY: 'k' });
    seen.status = 401;

    await compactNow($);
    await compactNow($);

    expect(seen.logs).toEqual(['typesafe requests fail (401); using the usual summary. Check TYPESAFE_API_KEY.']);
    expect(seen.toasts).toEqual([]);
    expect(seen.compactions).toBe(2);
  });

  it('announces no cut for a compaction computed ahead of time or run by a subagent', async ($, on) => {
    const seen = session(on, { TYPESAFE_API_KEY: 'k' });

    await compactNow($, { trigger: 'precompute' });
    await compactNow($, { agentId: 'a-1' });

    expect(seen.toasts).toEqual([]);
    expect(seen.compactions).toBe(0);
  });

  it('does not repeat an outage after a compaction that sent no request', async ($, on) => {
    const seen = session(on, { TYPESAFE_API_KEY: 'k' });
    seen.status = 401;

    await compactNow($);
    await compactNow($, { messages: [message('user', 'hello', { handle: 'h-0' })] });
    await compactNow($);

    expect(seen.logs).toHaveLength(1);
  });

  it('names the missing key once when a forced backend has none but the other does', { options: { decision_backend: 'gemini' } }, async ($, on) => {
    const seen = session(on, { TYPESAFE_API_KEY: 'k' });

    await compactNow($);
    await compactNow($);

    expect(seen.logs).toEqual([
      'decision_backend is gemini, but its key is not set; using the usual summary. Set GEMINI_DECISIONS_API_KEY or GEMINI_API_KEY.',
    ]);
    expect(seen.compactions).toBe(2);
  });

  it('stays out of the way without a key: no message and no early compaction', async ($, on) => {
    const seen = session(on, {});

    await compactNow($);
    expect(seen.compactions).toBe(1);

    await endTurn($);
    expect(seen.compactions).toBe(1);
    expect([...seen.logs, ...seen.toasts]).toEqual([]);
  });
});
