import type { JevEndpoint } from './jev-settings.ts'

export type Question =
  | { type: 'score'; instructions: string; criteria: readonly string[] }
  | { type: 'noul'; instructions: string; criteria: { true: string; false: string } }

export type FailureReason = 'timeout' | 'network' | 'http' | 'bad_answer'
export type JevReply =
  | { ok: true; model: string; answers: Record<string, unknown>; ms: number }
  | { ok: false; reason: FailureReason; status?: number; ms: number }

const DEFAULT_TIMEOUT_MS = 5000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** One deadline covers the retry too, so a slow service never holds a task longer than this. */
export async function askJev(
  endpoint: JevEndpoint,
  state: Record<string, string | string[]>,
  questions: Record<string, Question>,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<JevReply> {
  const started = performance.now()
  const deadline = AbortSignal.timeout(timeoutMs)
  const ms = (): number => Math.round(performance.now() - started)
  const body = JSON.stringify({ model: endpoint.model, state, questions })

  const send = async (): Promise<JevReply> => {
    try {
      const response = await fetch(endpoint.url, {
        method: 'POST',
        // A redirect would carry the task summary to a host nobody chose.
        redirect: 'error',
        signal: deadline,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${endpoint.key}` },
        body
      })
      if (!response.ok) {
        await response.body?.cancel()
        return { ok: false, reason: 'http', status: response.status, ms: ms() }
      }
      const text = await response.text()
      const reply = parseReply(text)
      return reply
        ? { ok: true, ...reply, ms: ms() }
        : { ok: false, reason: 'bad_answer', ms: ms() }
    } catch {
      return { ok: false, reason: deadline.aborted ? 'timeout' : 'network', ms: ms() }
    }
  }

  const first = await send()
  const status = first.ok ? 0 : (first.status ?? 0)
  const retryable = !first.ok && (first.reason === 'network' || status === 429 || status >= 500)
  return retryable && !deadline.aborted ? send() : first
}

function parseReply(text: string): { model: string; answers: Record<string, unknown> } | null {
  try {
    const value: unknown = JSON.parse(text)
    return isRecord(value) && typeof value.model === 'string' && isRecord(value.answers)
      ? { model: value.model, answers: value.answers }
      : null
  } catch {
    return null
  }
}

function isProbability(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value <= 1
}

export function readNoul(answer: unknown): number | null {
  return isRecord(answer) && isProbability(answer.noul) ? answer.noul : null
}

export function readScore(answer: unknown): [number, number, number] | null {
  if (!isRecord(answer) || !isRecord(answer.probabilities)) {
    return null
  }
  const { 0: a, 1: b, 2: c } = answer.probabilities
  if (!isProbability(a) || !isProbability(b) || !isProbability(c)) {
    return null
  }
  // Jev rounds to two decimals, so the sum can miss 1 slightly.
  return Math.abs(a + b + c - 1) <= 0.05 ? [a, b, c] : null
}
