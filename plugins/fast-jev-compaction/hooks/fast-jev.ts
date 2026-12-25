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
    backend: COMPACTION_BACKENDS.find((name) => name === options['backend']) ?? 'auto',
  };
  const apiKey = optionString(options, 'apiKey');
  if (apiKey) config.apiKey = apiKey;
  const geminiApiKey = optionString(options, 'geminiApiKey');
  if (geminiApiKey) config.geminiApiKey = geminiApiKey;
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

/** The backend to ask: the configured one, or under `auto` TypeSafe and then Gemini, whichever has a key. */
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

export function summarize(result: CompactResult): string {
  const { stats } = result;
  const parts = [
    stats.kept > 0 ? `${stats.kept} kept` : '',
    stats.resultsDropped > 0 ? `${stats.resultsDropped} results truncated` : '',
    stats.callsDropped > 0 ? `${stats.callsDropped} call_dropped` : '',
    stats.pinned > 0 ? `${stats.pinned} pinned` : '',
  ].filter(Boolean);
  return `${percent(reductionRatio(result))} reduction; ${
    parts.join(', ') || 'no tool calls'
  }; state ~${stats.stateTokens} tokens (${stats.stateStage}) in ${stats.requests} request(s)`;
}

const UI_LOG_MAX_CHARS = 4096;
// Room for the "decisions (i/n): " prefix each chunk gets.
const LOG_PREFIX_RESERVE = 24;

function decisionEntries(result: CompactResult): string[] {
  return result.decisions
    .filter((d) => d.reason !== 'pinned')
    .map(
      (d) =>
        `${d.id}:${d.tool}:${d.action}/call=${d.keepCall.toFixed(2)}/result=${d.keepResult.toFixed(2)}`,
    );
}

export function decisionLog(result: CompactResult): string {
  return decisionEntries(result).join(' ');
}

export function decisionLogLines(
  result: CompactResult,
  maxChars: number = UI_LOG_MAX_CHARS,
): string[] {
  const entries = decisionEntries(result);
  if (entries.length === 0) return ['decisions: (none)'];
  const chunks: string[] = [];
  let current = '';
  for (const entry of entries) {
    const next = current ? `${current} ${entry}` : entry;
    if (current && next.length > maxChars - LOG_PREFIX_RESERVE) {
      chunks.push(current);
      current = entry;
    } else current = next;
  }
  chunks.push(current);
  return chunks.map((chunk, index) =>
    chunks.length === 1
      ? `decisions: ${chunk}`
      : `decisions (${index + 1}/${chunks.length}): ${chunk}`,
  );
}

export async function resolveKeys(
  $: {
    env: { get: (name: string) => Promise<string | undefined> };
    settings: { read: () => Promise<Readonly<Record<string, unknown>>> };
  },
  config: HookConfig,
): Promise<Pick<HookConfig, 'apiKey' | 'geminiApiKey'>> {
  const keys = await providerKeys($, { typesafe_api_key: config.apiKey, gemini_api_key: config.geminiApiKey });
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

function notify(
  $: {
    ui: {
      log: (text: string) => void;
      toast: (text: string, options?: { timeoutMs?: number }) => void;
    };
  },
  text: string,
): void {
  $.ui.log(text);
  $.ui.toast(text, { timeoutMs: 15_000 });
}

export const register: Register = (on: On, options: PluginOptions) => {
  const configured = resolveHookConfig(options);
  let compacting = false;

  on('session.compact', async ($, event, next) => {
    try {
      const config = { ...configured, ...(await resolveKeys($, configured)) };
      const { result, messages } = await compactSession(event.messages, config, async (url, init) => {
        const response = await $.http.fetch(url, init);
        return { status: response.status, ok: response.ok, text: response.text };
      });
      for (const line of decisionLogLines(result)) $.ui.log(line);
      if (reductionRatio(result) < config.minReductionRatio) {
        notify(
          $,
          `fallback to built-in summary (below ${percent(config.minReductionRatio)} minimum: ${summarize(result)})`,
        );
        return next(event);
      }
      notify(
        $,
        `kept ${messages.length}/${event.messages.length} messages, no summary (${summarize(result)})`,
      );
      return { messages };
    } catch (error) {
      notify(
        $,
        `fallback to built-in summary (${error instanceof Error ? error.message : String(error)})`,
      );
      return next(event);
    }
  });

  on('turn.complete', async ($, event: TurnCompleteInput, next) => {
    if (compacting) return next(event);
    try {
      const { context } = await $.session.usage();
      if ((context.percent ?? 0) < configured.compactAtPercent) return next(event);
      compacting = true;
      await $.session.compact();
    } catch (error) {
      $.ui.log(
        `auto-compact skipped (${error instanceof Error ? error.message : String(error)})`,
      );
    } finally {
      compacting = false;
    }
    return next(event);
  });
};
