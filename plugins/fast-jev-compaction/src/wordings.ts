import { noulAnswer } from './request.ts';
import type { CallAnswer, JevQuestion, JevResponse, ToolCall, Wording } from './types.ts';

// Each backend reads its own wording and gets its own cutoffs, fitted on its own answers to these exact questions
// (Gemini Decision 2 and Jev 1.16 put p on different scales, so a cutoff never carries over between them).
// No call is dropped (call cutoff 0): no budget for losing a call the session later needs was set.

const SUMMARY_CHARS = 200;
const PRIMARY_INPUT_KEYS = ['file_path', 'notebook_path', 'command', 'pattern', 'query', 'url'];

/** gemini-decision-2: reads criteria literally, so the clauses are broad and joined with "or". */
export const geminiWording: Wording = {
  questionsFor(call, totalCalls) {
    const subject = `Tool call ${call.id} (${call.tool}) is call ${position(call)} of ${totalCalls}. Its input: <input>${collapsedSummary(call.input)}</input>\n`;
    return {
      [`call_${call.id}`]: noul(callQuestion(call)),
      [`result_${call.id}`]: noul(
        `${subject}The output of this call concerns a file, command or thing the assistant is still working on. Judge this from the latest user requests and the latest messages.`,
      ),
    };
  },
  answerFor,
  cutoffs: { result: 0.28, readOffset: 0.05, call: 0 },
};

/** jev-1.16.0: plain, short questions; its answers vary between identical requests, so each batch is asked twice and averaged. */
export const jevWording: Wording = {
  questionsFor(call, totalCalls) {
    const subject = `Tool call ${call.id} (${call.tool}), call ${position(call)} of ${totalCalls}, input ${JSON.stringify(plainSummary(call.input))}.`;
    return {
      [`call_${call.id}`]: noul(callQuestion(call)),
      [`result_${call.id}`]: noul(
        `${subject} Its output concerns a file, command or thing the assistant is still working on, judging by the latest user requests and the latest messages.`,
      ),
    };
  },
  answerFor,
  cutoffs: { result: 0.78, readOffset: 0.4, call: 0 },
  asks: 2,
};

function answerFor(answers: JevResponse['answers'], call: ToolCall): CallAnswer {
  return {
    keepCall: noulAnswer(answers, `call_${call.id}`),
    keepResult: noulAnswer(answers, `result_${call.id}`),
  };
}

function callQuestion(call: ToolCall): string {
  return `Tool call ${call.id} (${call.tool}) should stay in the history: knowing this call was made, with its input, still matters for what the assistant does next`;
}

function position(call: ToolCall): number {
  return Number(call.id.slice(1));
}

function noul(instructions: string): JevQuestion {
  return { type: 'noul', instructions };
}

function collapsedSummary(input: Record<string, unknown>): string {
  const line = primaryInput(input).replace(/\s+/g, ' ');
  return line.length <= SUMMARY_CHARS ? line : `${line.slice(0, SUMMARY_CHARS - 1)}…`;
}

function plainSummary(input: Record<string, unknown>): string {
  const text = primaryInput(input);
  return text.length <= SUMMARY_CHARS ? text : `${text.slice(0, SUMMARY_CHARS - 1)}…`;
}

function primaryInput(input: Record<string, unknown>): string {
  const key = PRIMARY_INPUT_KEYS.find((name) => typeof input?.[name] === 'string' && input[name]);
  return key ? (input[key] as string) : serialized(input);
}

function serialized(input: Record<string, unknown>): string {
  try {
    return JSON.stringify(input ?? {});
  } catch {
    return '[unserializable input]';
  }
}

