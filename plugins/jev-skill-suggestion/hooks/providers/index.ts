import type { DecisionProvider, ProviderName } from '../decision.ts'
import { gemini } from './gemini.ts'
import { typesafe } from './typesafe.ts'

type Entry = { label: string; env: string[]; create: (key: string, options) => DecisionProvider }

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

// A new provider is one adapter file, one entry here and its line in providerKeys.
const PROVIDERS: Record<ProviderName, Entry> = {
  typesafe: {
    label: 'TypeSafe',
    env: ['TYPESAFE_API_KEY'],
    create: (key, options) => typesafe(key, { endpoint: options?.typesafe_endpoint, model: options?.typesafe_model }),
  },
  gemini: {
    label: 'Gemini',
    env: ['GEMINI_DECISIONS_API_KEY', 'GEMINI_API_KEY'],
    create: (key, options) => gemini(key, { model: text(options?.gemini_model) || undefined }),
  },
}

export type Keys = Record<ProviderName, string>

export const PROVIDER_NAMES = Object.keys(PROVIDERS) as ProviderName[]
export const MODES = ['auto', ...PROVIDER_NAMES, 'both'] as const
// The mods runtime accepts only a literal name in $.env.get and no $ passed through a dynamic call, so the keys are
// read here rather than by each entry. Keys come from the environment only, never from plugin options.
export async function providerKeys($): Promise<Keys> {
  return {
    typesafe: text(await $.env.get('TYPESAFE_API_KEY')),
    gemini: text(await $.env.get('GEMINI_DECISIONS_API_KEY')) || text(await $.env.get('GEMINI_API_KEY')),
  }
}

export function hasAnyKey(keys: Keys): boolean {
  return PROVIDER_NAMES.some((name) => keys[name])
}

export function missingKey(name: ProviderName): string {
  const { label, env } = PROVIDERS[name]
  return `no ${label} API key; set ${env.join(' or ')}`
}

export function label(name: ProviderName): string {
  return PROVIDERS[name].label
}

export function createProvider(name: ProviderName, keys: Keys, options): DecisionProvider {
  return PROVIDERS[name].create(keys[name], options)
}

// `requested` is the caller's explicit pick, so it wins over the configured mode. Under auto, `preferred` lists the
// decision's backends best-scoring first in its eval, and the first one with a key answers alone.
export function chooseBackends(options, requested: unknown, keys: Keys, preferred: readonly ProviderName[]): ProviderName[] {
  if (requested !== undefined && !(MODES as readonly unknown[]).includes(requested))
    throw new Error(`\`backend\` must be ${MODES.slice(0, -1).join(', ')} or both`)
  const configured = text(options?.decision_backend)
  const mode = (requested ?? ((MODES as readonly string[]).includes(configured) ? configured : 'auto')) as (typeof MODES)[number]
  if (mode === 'auto') {
    const best = preferred.find((name) => keys[name])
    if (!best) throw new Error(preferred.map(missingKey).join('; or '))
    return [best]
  }
  const names: ProviderName[] = mode === 'both' ? [...PROVIDER_NAMES] : [mode]
  const missing = names.find((name) => !keys[name])
  if (missing) throw new Error(missingKey(missing))
  const primary = primaryBackend(options)
  return names.includes(primary) ? [primary, ...names.filter((n) => n !== primary)] : names
}

export function primaryBackend(options): ProviderName {
  const configured = text(options?.primary_backend)
  return (PROVIDER_NAMES as string[]).includes(configured) ? (configured as ProviderName) : 'typesafe'
}

// Appends one JSON line through sh with the path and line as arguments, so neither is parsed as shell code.
export async function appendLine($, path: string, line: string): Promise<void> {
  await $.process.run(['sh', '-c', 'mkdir -p "$(dirname "$1")" && printf "%s\\n" "$2" >> "$1"', 'sh', path, line], { timeoutMs: 10_000 })
}
