import type {
  On,
  PluginOptions,
  Register,
  SessionMessage,
  ToolResultSummary,
  ToolUseSummary,
  TurnCompleteInput,
} from 'claude-code';

import { compact, isFiniteNumber, reductionRatio } from '../src/compact.ts';
import type { DecisionRequest, ProviderName, Questions } from './decision.ts';
import { gemini } from './providers/gemini.ts';
import { PROVIDER_NAMES, providerKeys } from './providers/index.ts';
import { buildJevRequest, DEFAULT_MODEL, parseJevResponse } from '../src/request.ts';
import { geminiWording, jevWording } from '../src/wordings.ts';
import type {
  CompactOptions,
  CompactResult,
  JevAsker,
  JevQuestions,
  JevResponse,
  JevState,
  Message,
  ToolResult,
  ToolUse,
} from '../src/types.ts';

export const COMPACTION_BACKENDS = ['auto', ...PROVIDER_NAMES] as const;
export type Backend = ProviderName;

const HOOK_DEFAULTS = {
  compactAtPercent: 60,
  minReductionRatio: 0.25,
};

// Pinned: each backend's cutoffs were measured on this model and do not carry over to another.
export const GEMINI_MODEL = 'gemini-decision-2';

export type HookFetchInit = {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
};

export type HookFetchResponse = {
  status: number;
  ok: boolean;
  text: string;
};

/** The shape of `$.http.fetch`, so the hook can be driven without an engine. */
export type HookFetch = (url: string, init?: HookFetchInit) => Promise<HookFetchResponse>;

export type HookConfig = CompactOptions & {
  apiKey?: string;
  geminiApiKey?: string;
  backend: (typeof COMPACTION_BACKENDS)[number];
  compactAtPercent: number;
  minReductionRatio: number;
};

function optionNumber(options: PluginOptions, key: string, fallback: number): number {
  const value = options[key];
  return isFiniteNumber(value) ? value : fallback;
}

function optionString(options: PluginOptions, key: string): string | undefined {
  const value = options[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** Reads the plugin's `userConfig` values; anything missing takes the defaults. */
export function resolveHookConfig(options: PluginOptions): HookConfig {
  const numbers: Partial<Omit<CompactOptions, 'goal'>> = {};
  for (const key of [
    'preserveRecentMessages',
    'maxStateTokens',
    'maxRequestTokens',
    'truncateHeadChars',
  ] as const) {
    const value = options[key];
    if (isFiniteNumber(value)) numbers[key] = value;
  }
  const config: HookConfig = {
    ...numbers,
    compactAtPercent: optionNumber(options, 'compactAtPercent', HOOK_DEFAULTS.compactAtPercent),
    minReductionRatio: optionNumber(
      options,
      'minReductionRatio',
      HOOK_DEFAULTS.minReductionRatio,
    ),
    backend: COMPACTION_BACKENDS.find((name) => name === options['decision_backend']) ?? 'auto',
  };
  const goal = optionString(options, 'goal');
  if (goal) config.goal = goal;
  return config;
}

/** A `JevAsker` over the engine's `$.http.fetch`. */
export function jevAsker(fetchFn: HookFetch, apiKey: string, model: string = DEFAULT_MODEL): JevAsker {
  return {
    async ask(state, questions) {
      const request = buildJevRequest({ apiKey, model }, state, questions);
      const response = await fetchFn(request.url, {
        method: request.method,
        headers: request.headers,
        body: request.body,
      });
      return parseJevResponse(response.status, response.ok, response.text);
    },
  };
}

/** The compaction questions in the shared decision format; every one of them is a yes/no `noul`. */
export function toDecisionRequest(state: JevState, questions: JevQuestions): DecisionRequest {
  const converted: Questions = {};
  for (const [key, question] of Object.entries(questions)) {
    if (question.type !== 'noul') throw new Error(`Gemini backend cannot ask the ${question.type} question ${key}`);
    const { true: yes, false: no } = question.criteria ?? {};
    converted[key] = {
      type: 'binary',
      instructions: question.instructions,
      ...(yes && no ? { criteria: { yes, no } } : {}),
    };
  }
  return { input: typeof state === 'string' ? { state } : (state as Record<string, unknown>), questions: converted };
}

/** A `JevAsker` that puts the same questions to Gemini Decision. */
export function geminiAsker(fetchFn: HookFetch, apiKey: string, model: string = GEMINI_MODEL): JevAsker {
  const provider = gemini(apiKey, { model });
  return {
    async ask(state, questions) {
      const request = toDecisionRequest(state, questions);
      const { url, init } = provider.encode(request);
      const response = await fetchFn(url, init);
      if (!response.ok) throw new Error(provider.failure(response).message);
      const { answers } = provider.decode(request, response);
      const jev: JevResponse['answers'] = {};
      for (const [key, answer] of Object.entries(answers)) if (answer.type === 'binary') jev[key] = { noul: answer.p };
      return { model: provider.model, answers: jev };
    },
  };
}

/**
 * The backend to ask: the configured one, or under `auto` TypeSafe and then Gemini, whichever has a key. Jev goes first
 * because its pass at a matched share of unused output holds, while Gemini's holds only at cutoffs at or below 0.21.
 * Gemini dropped fewer needed outputs on the untouched check (70.2% against 75.9%) with one request where Jev needs two.
 */
export function compactionBackend(config: Pick<HookConfig, 'backend' | 'apiKey' | 'geminiApiKey'>): Backend {
  if (config.backend === 'typesafe' && !config.apiKey) throw new Error('TYPESAFE_API_KEY is not configured');
  if (config.backend === 'gemini' && !config.geminiApiKey) throw new Error('GEMINI_DECISIONS_API_KEY is not configured');
  if (config.backend !== 'auto') return config.backend;
  if (config.apiKey) return 'typesafe';
  if (config.geminiApiKey) return 'gemini';
  throw new Error('neither TYPESAFE_API_KEY nor GEMINI_DECISIONS_API_KEY is configured');
}

function toolUseSummary(tool: ToolUse): ToolUseSummary {
  const summary: ToolUseSummary = {
    tool_use_id: tool.tool_use_id,
    tool: tool.tool,
    input: tool.input,
  };
  if (tool.text !== undefined) summary.text = tool.text;
  if (tool.isError) summary.isError = true;
  return summary;
}

function toolResultSummary(result: ToolResult): ToolResultSummary {
  return {
    tool_use_id: result.tool_use_id,
    text: result.text,
    isError: result.isError ?? false,
  };
}

/**
 * Maps the library's output back onto session messages. Whatever came back
 * unchanged (a message, a tool use, a tool result) is the engine's own object,
 * handle included; anything rebuilt is a fresh message without a handle, so the
 * engine takes the edited content instead of its original.
 */
export function toSessionMessages(
  input: readonly SessionMessage[],
  output: readonly Message[],
): SessionMessage[] {
  const messages = new Map<Message, SessionMessage>();
  const uses = new Map<ToolUse, ToolUseSummary>();
  const results = new Map<ToolResult, ToolResultSummary>();
  for (const message of input) {
    messages.set(message, message);
    for (const tool of message.toolUses) uses.set(tool, tool);
    for (const result of message.toolResults ?? []) results.set(result, result);
  }
  return output.map((message) => {
    const own = messages.get(message);
    if (own) return own;
    const rebuilt: SessionMessage = {
      role: message.role,
      text: message.text,
      toolUses: message.toolUses.map((tool) => uses.get(tool) ?? toolUseSummary(tool)),
    };
    if (message.toolResults && message.toolResults.length > 0) {
      rebuilt.toolResults = message.toolResults.map(
        (result) => results.get(result) ?? toolResultSummary(result),
      );
    }
    return rebuilt;
  });
}

export type SessionCompaction = {
  result: CompactResult;
  messages: SessionMessage[];
};

/** Runs the library over a session transcript; throws when no backend has a key or the backend fails. */
export async function compactSession(
  messages: readonly SessionMessage[],
  config: HookConfig,
  fetchFn: HookFetch,
): Promise<SessionCompaction> {
  const isGemini = compactionBackend(config) === 'gemini';
  const asker = isGemini ? geminiAsker(fetchFn, config.geminiApiKey!) : jevAsker(fetchFn, config.apiKey!);
  const result = await compact(messages, asker, { ...config, wording: isGemini ? geminiWording : jevWording });
  return { result, messages: toSessionMessages(messages, result.messages) };
}

function percent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

export async function resolveKeys(
  $: {
    env: { get: (name: string) => Promise<string | undefined> };
    settings: { read: () => Promise<Readonly<Record<string, unknown>>> };
  },
): Promise<Pick<HookConfig, 'apiKey' | 'geminiApiKey'>> {
  const keys = await providerKeys($);
  return { apiKey: keys.typesafe || (await settingsTypesafeKey($)), geminiApiKey: keys.gemini || undefined };
}

async function settingsTypesafeKey($: {
  settings: { read: () => Promise<Readonly<Record<string, unknown>>> };
}): Promise<string | undefined> {
  const settings = await $.settings.read();
  const env = settings['env'];
  if (env && typeof env === 'object') {
    const value = (env as Record<string, unknown>)['TYPESAFE_API_KEY'];
    if (typeof value === 'string' && value) return value;
  }
  return undefined;
}

const KEY_VARIABLES: Record<Backend, string> = {
  typesafe: 'TYPESAFE_API_KEY',
  gemini: 'GEMINI_DECISIONS_API_KEY or GEMINI_API_KEY',
};

function isKeyRejected(backend: Backend, cause: string): boolean {
  // Gemini answers an invalid key with 400; elsewhere that is a malformed request.
  return cause === '401' || cause === '403' || (backend === 'gemini' && cause === '400');
}

/** The transcript line for a backend whose requests started to fail. */
export function describeOutage(backend: Backend, cause: string): string {
  const hint = isKeyRejected(backend, cause) ? ` Check ${KEY_VARIABLES[backend]}.` : '';
  return `${backend} requests fail (${cause}); using the usual summary.${hint}`;
}

/** The forced backend's missing key, when only the other backend has one: the plugin would stay idle unexplained. */
export function describeMissingKey(config: HookConfig): string | null {
  const hasAnyKey = Boolean(config.apiKey || config.geminiApiKey);
  if (config.backend === 'auto' || !hasAnyKey) return null;
  return `decision_backend is ${config.backend}, but its key is not set; using the usual summary. Set ${KEY_VARIABLES[config.backend]}.`;
}

function usableBackend(config: HookConfig): Backend | null {
  try {
    return compactionBackend(config);
  } catch {
    return null;
  }
}

export const register: Register = (on: On, options: PluginOptions) => {
  const configured = resolveHookConfig(options);
  let compacting = false;
  let isOutageReported = false;
  let isMissingKeyReported = false;

  on('session.compact', async ($, event, next) => {
    const config = { ...configured, ...(await resolveKeys($)) };
    const backend = usableBackend(config);
    if (!backend) {
      const missingKey = describeMissingKey(config);
      if (missingKey && !isMissingKeyReported) {
        isMissingKeyReported = true;
        $.ui.log(missingKey);
      }
      return next(event);
    }

    // A precompute installs nothing and a subagent's transcript is not on screen.
    const isVisible = event.trigger !== 'precompute' && !event.agentId;
    const toast = (text: string) => {
      if (isVisible) $.ui.toast(text);
    };

    let failure: string | null = null;
    try {
      const { result, messages } = await compactSession(event.messages, config, async (url, init) => {
        try {
          const response = await $.http.fetch(url, init);
          if (!response.ok) failure = String(response.status);
          return { status: response.status, ok: response.ok, text: response.text };
        } catch (error) {
          failure = 'request error';
          throw error;
        }
      });
      if (result.stats.requests > 0) isOutageReported = false;
      if (reductionRatio(result) < config.minReductionRatio) {
        toast('Little to remove, using the usual summary');
        return next(event);
      }
      toast(`Context cut by ${percent(reductionRatio(result))}, no summary needed`);
      return { messages };
    } catch {
      if (!failure) toast('Could not trim this conversation, using the usual summary');
      else if (!isOutageReported) {
        isOutageReported = true;
        $.ui.log(describeOutage(backend, failure));
      }
      return next(event);
    }
  });

  on('turn.complete', async ($, event: TurnCompleteInput, next) => {
    if (compacting) return next(event);
    try {
      const { context } = await $.session.usage();
      if ((context.percent ?? 0) < configured.compactAtPercent) return next(event);
      // Without a key this would only bring Claude Code's own summary forward.
      if (!usableBackend({ ...configured, ...(await resolveKeys($)) })) return next(event);
      compacting = true;
      await $.session.compact();
    } catch {
      // Claude Code still compacts on its own when the context fills up.
    } finally {
      compacting = false;
    }
    return next(event);
  });
};
