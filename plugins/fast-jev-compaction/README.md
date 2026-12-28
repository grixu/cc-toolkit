# fast-jev-compaction

fast-jev-compaction replaces Claude Code's compaction summary with the original conversation, minus the tool calls and tool outputs a decision model judges Claude no longer needs. Everything it keeps stays word for word; user and assistant text is never rewritten. When it cannot remove enough, Claude Code's own summary runs as usual.

Ported from [tamaratran/fast-jev-compaction](https://github.com/tamaratran/fast-jev-compaction) 0.3.0 (MIT, see `LICENSE`). This copy adds Gemini Decision as a backend and reads the keys from the environment.

## Install

```
/plugin marketplace add grixu/cc-toolkit
/plugin install fast-jev-compaction@cc-toolkit
```

If you installed the upstream plugin (`fast-jev-compaction@fast-jev-compaction`), uninstall it, or both hooks compact the same session.

## Requirements

A key for one of the two backends:

- TypeSafe's Jev (`jev-1.16.0`): `TYPESAFE_API_KEY` in the environment, or under `env` in Claude Code's `settings.json`.
- Google's Gemini Decision (`gemini-decision-2`): a Gemini Developer API key with access to the Decisions API, in `GEMINI_DECISIONS_API_KEY` or `GEMINI_API_KEY`.

Keys are not plugin options. Export them before you start `claude`, for example in your shell profile. With neither, every compaction falls back to Claude Code's summary.

## Options

Every option may stay empty or at its default.

| Option | Default | What it does |
|---|---|---|
| `decision_backend` | `auto` | `auto` uses TypeSafe when its key is set, otherwise Gemini; `typesafe` or `gemini` uses that one only. |
| `preserveRecentMessages` | `6` | Newest messages never touched. The first message is always kept too. |
| `compactAtPercent` | `60` | Context usage at which the end of a turn requests a compaction. |
| `minReductionRatio` | `0.25` | Minimum share of characters a compaction must remove; below it Claude Code's summary runs instead. |
| `maxStateTokens` | `25000` | Estimated token budget for the conversation sent with every request. |
| `maxRequestTokens` | `30000` | Estimated token budget for the conversation plus one batch of questions. |
| `truncateHeadChars` | `300` | Characters kept from a tool output that is dropped; `0` keeps only the note. |

`auto` asks Jev first: its eval pass at a matched share of unused output holds, while Gemini's holds only at lower cutoffs. Gemini dropped fewer needed outputs on the untouched check and sends one request where Jev sends two.

## How it works

The plugin hooks `session.compact` and `turn.complete`. At the end of a turn whose context usage has reached `compactAtPercent`, it asks Claude Code to compact; `/compact` and auto-compaction go the same way.

1. Every tool call is paired with its output. Calls in the first message or in the newest `preserveRecentMessages` messages are pinned and never touched.
2. The model is sent the whole conversation so far, oldest first, with each tool output replaced by a short note (`ok, 4213 chars (omitted)`). Nothing is summarized.
3. That conversation is fitted into `maxStateTokens` in stages, each only when the one before was not enough: tool inputs truncated, long texts abridged oldest first, old messages collapsed to a note, old tool calls reduced to one line each, old call-less messages left out. If it still does not fit, the compaction falls back.
4. For every call that is not pinned, the model answers one question, worded for each backend: does the output belong to work the assistant is still doing? Jev is asked twice and the two answers are averaged, because its answers vary between runs.
5. The questions are split across as many requests as `maxRequestTokens` needs, each with the same conversation; they run at once.
6. Per call: when the answer reaches the backend's cutoff, the output stays; otherwise it is cut to `truncateHeadChars` plus a note. A `Read` output gets a lower cutoff: 0.40 instead of 0.90 on Jev, 0.23 instead of 0.28 on Gemini. Calls themselves always stay. The models and cutoffs are fixed, because the cutoffs were measured on these models and do not carry over to another one.
7. The message list is rebuilt. Untouched messages keep their identity, and no output is ever left without its call.

A failed or malformed answer, a missing key, a conversation that cannot be fitted, or a reduction under `minReductionRatio` falls back to Claude Code's summary.

## What you see

| Outcome | What appears |
|---|---|
| Trimmed | A toast: `Context cut by 42%, no summary needed` |
| Too little to remove, or the conversation cannot be trimmed | A toast that says the usual summary runs |
| Requests fail | One transcript line with the status code, not repeated until a compaction succeeds |
| `decision_backend` forces a backend with no key, and the other one has a key | One transcript line per session that names the missing variable |
| Compaction computed ahead of time, or a subagent's | No toast |
| No key | Nothing, and the plugin does not ask for a compaction at `compactAtPercent` either |

## Privacy

Each compaction sends the conversation (tool outputs replaced by notes) to the backend whose key is in use: TypeSafe or Google.

## Limitations

- Only tool calls and outputs are removed; text messages are only abridged in what the model reads.
- Token counts are estimated from characters, not counted by a tokenizer.
- A probability is not proof that an output is safe to drop. Claude can always run the tool again.
- The full conversation is resent with every request, so a long history costs one request per handful of questions.
