import { askJev, readNoul, type FailureReason, type Question } from './jev-client.ts'
import type { JevSettings } from './jev-settings.ts'
import { prepareState, type Purpose, type StateInput } from './outgoing-state.ts'

export type Probabilities<K extends string> =
  | { ok: true; model: string; p: Record<K, number>; ms: number }
  | { ok: false; reason: FailureReason | 'settings' | 'secret' | 'empty' }

/** Yes/no questions about one filtered text; a single bad answer fails the whole call. */
export async function askProbabilities<K extends string>(
  purpose: Purpose,
  input: StateInput,
  questions: Record<K, Question>,
  settings: JevSettings,
  timeoutMs?: number
): Promise<Probabilities<K>> {
  const outgoing = prepareState(purpose, input)
  if (!outgoing.ok) {
    return { ok: false, reason: outgoing.reason }
  }
  if (!settings.ok) {
    return { ok: false, reason: settings.reason }
  }
  const reply = await askJev(settings.endpoint, outgoing.state, questions, timeoutMs)
  if (!reply.ok) {
    return { ok: false, reason: reply.reason }
  }
  const p: Partial<Record<K, number>> = {}
  for (const name in questions) {
    const value = readNoul(reply.answers[name])
    if (value === null) {
      return { ok: false, reason: 'bad_answer' }
    }
    p[name] = value
  }
  return isComplete(p, questions)
    ? { ok: true, model: reply.model, p, ms: reply.ms }
    : { ok: false, reason: 'bad_answer' }
}

function isComplete<K extends string>(
  p: Partial<Record<K, number>>,
  questions: Record<K, Question>
): p is Record<K, number> {
  return Object.keys(questions).every((name) => name in p)
}
