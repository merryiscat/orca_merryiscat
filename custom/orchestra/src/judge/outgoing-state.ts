import { isEmptyAfterRemoval, removeCode } from './code-removal.ts'
import { findSecret } from './secret-scan.ts'

/** The only fields each purpose may send. The first one must survive filtering. */
const FIELDS = {
  assignment: ['goal', 'scope', 'verify', 'notes'],
  question: ['question'],
  agreement: ['answer_a', 'answer_b'],
  same_finding: ['finding_a', 'finding_b'],
  order: ['first', 'second', 'purpose']
} as const

export type Purpose = keyof typeof FIELDS
export type StateInput = Record<string, string | readonly string[] | undefined>
export type OutgoingState =
  | { ok: true; state: Record<string, string | string[]>; removed: number }
  | { ok: false; reason: 'secret' | 'empty'; detail: string }

/** A caller tried to send something this purpose never sends; nothing leaves the machine. */
export class ForbiddenFieldError extends Error {}

const HEAD = 3000
const TAIL = 1000

function clamp(text: string): string {
  return text.length <= HEAD + TAIL ? text : `${text.slice(0, HEAD)}\n…\n${text.slice(-TAIL)}`
}

export function prepareState(purpose: Purpose, input: StateInput): OutgoingState {
  const allowed: readonly string[] = FIELDS[purpose]
  const unknown = Object.keys(input).filter((name) => !allowed.includes(name))
  if (unknown.length > 0) {
    throw new ForbiddenFieldError(`${purpose}: field not allowed: ${unknown.join(', ')}`)
  }

  // Scanned together so a secret cannot hide by straddling two fields, and before code is cut out.
  const secret = findSecret(Object.values(input).flat().join('\n'))
  if (secret) {
    return { ok: false, reason: 'secret', detail: secret }
  }

  const state: Record<string, string | string[]> = {}
  let removed = 0
  const clean = (text: string): string => {
    const result = removeCode(text)
    removed += result.removed
    return clamp(result.text)
  }
  for (const name of allowed) {
    const value = input[name]
    if (value !== undefined) {
      state[name] = typeof value === 'string' ? clean(value) : value.map(clean)
    }
  }

  const required =
    purpose === 'assignment' || purpose === 'question' ? allowed.slice(0, 1) : allowed
  const empty = required.find((name) => {
    const value = state[name]
    return typeof value !== 'string' || isEmptyAfterRemoval(value)
  })
  return empty ? { ok: false, reason: 'empty', detail: empty } : { ok: true, state, removed }
}
