import type { Assignment } from './assignment.ts'

export type SpentLimits = { fable: boolean; astra: boolean }

function field(value: unknown, ...path: string[]): unknown {
  return path.reduce<unknown>(
    (at, name) => (typeof at === 'object' && at !== null ? Reflect.get(at, name) : undefined),
    value
  )
}

/** An unreadable or already reset window counts as open: a refused start is recoverable. */
export function readSpentLimits(accounts: unknown, now = Date.now()): SpentLimits {
  const spent = (provider: string, window: string): boolean => {
    const used = field(accounts, 'rateLimits', provider, window, 'usedPercent')
    const resetsAt = field(accounts, 'rateLimits', provider, window, 'resetsAt')
    return (
      typeof used === 'number' && used >= 100 && !(typeof resetsAt === 'number' && resetsAt <= now)
    )
  }
  return {
    fable: spent('claude', 'fableWeekly'),
    astra: spent('codex', 'session') || spent('codex', 'weekly')
  }
}

export function withinLimits(assignment: Assignment, spent: SpentLimits): Assignment {
  let next = assignment
  if (next.model === 'gpt-6.3-astra' && spent.astra) {
    next = { ...next, agent: 'claude', model: 'fable', why: [...next.why, 'astra_limit'] }
  }
  if (next.model === 'fable' && spent.fable) {
    next = { ...next, model: 'opus', why: [...next.why, 'fable_limit'] }
  }
  return next
}
