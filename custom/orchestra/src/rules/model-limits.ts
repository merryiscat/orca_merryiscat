import type { Assignment } from './assignment.ts'

export type SpentLimits = {
  fable: boolean
  /** Fable still has room, but the week is being used up faster than it passes. */
  fableAhead?: boolean
  astra: boolean
  /** When Claude opens again, if every Claude model is out until then. */
  claudeUntil: number | null
}

export type PaceRule = {
  fable: boolean
  /** Percentage points the use may run ahead of the week. */
  margin: number
  /** The rule waits until this time. */
  since: number | null
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

function field(value: unknown, ...path: string[]): unknown {
  return path.reduce<unknown>(
    (at, name) => (typeof at === 'object' && at !== null ? Reflect.get(at, name) : undefined),
    value
  )
}

function isAheadOfWeek(accounts: unknown, now: number, pace: PaceRule): boolean {
  const used = field(accounts, 'rateLimits', 'claude', 'fableWeekly', 'usedPercent')
  const resetsAt = field(accounts, 'rateLimits', 'claude', 'fableWeekly', 'resetsAt')
  if (!pace.fable || (pace.since !== null && now < pace.since)) {
    return false
  }
  if (typeof used !== 'number' || typeof resetsAt !== 'number' || resetsAt <= now) {
    return false
  }
  const passed = Math.max(0, 1 - (resetsAt - now) / WEEK_MS) * 100
  return used > passed + pace.margin
}

/** An unreadable or already reset window counts as open: a refused start is recoverable. */
export function readSpentLimits(accounts: unknown, now = Date.now(), pace?: PaceRule): SpentLimits {
  const spent = (provider: string, window: string): boolean => {
    const used = field(accounts, 'rateLimits', provider, window, 'usedPercent')
    const resetsAt = field(accounts, 'rateLimits', provider, window, 'resetsAt')
    return (
      typeof used === 'number' && used >= 100 && !(typeof resetsAt === 'number' && resetsAt <= now)
    )
  }
  const claudeResets = ['session', 'weekly']
    .filter((window) => spent('claude', window))
    .map((window) => Number(field(accounts, 'rateLimits', 'claude', window, 'resetsAt')) || 0)
  const fableSpent = spent('claude', 'fableWeekly')
  const fableAhead = !fableSpent && pace !== undefined && isAheadOfWeek(accounts, now, pace)
  return {
    claudeUntil: claudeResets.length > 0 ? Math.max(...claudeResets) : null,
    fable: fableSpent || fableAhead,
    fableAhead,
    astra: spent('codex', 'session') || spent('codex', 'weekly')
  }
}

export function withinLimits(assignment: Assignment, spent: SpentLimits): Assignment {
  let next = assignment
  if (next.model === 'gpt-6.3-astra' && spent.astra) {
    next = { ...next, agent: 'claude', model: 'fable', why: [...next.why, 'astra_limit'] }
  }
  if (next.model === 'fable' && spent.fable) {
    const reason = spent.fableAhead ? 'fable_pace' : 'fable_limit'
    next = { ...next, model: 'opus', why: [...next.why, reason] }
  }
  return next
}
