import type { AssignRequest } from '../assign-task.ts'
import { BadInputError } from '../errors.ts'
import { SENIOR_MODELS, TIERS } from '../rules/assignment.ts'
import { Fields } from './read-input.ts'

export function parseAssignRequest(value: unknown): AssignRequest {
  const input = new Fields(value, ['kind', 'summary', 'guess', 'seniorModel'])
  const raw = typeof value === 'object' && value !== null && 'summary' in value ? value.summary : {}
  const summary = new Fields(raw, ['goal', 'scope', 'verify', 'notes'])
  const senior = input.optional('seniorModel')
  const seniorModel = SENIOR_MODELS.find((model) => model === senior)
  if (senior && !seniorModel) {
    throw new BadInputError(`seniorModel must be one of ${SENIOR_MODELS.join(', ')}`)
  }
  return {
    kind: input.optional('kind')
      ? input.oneOf('kind', ['work', 'integrate', 'review', 'judge'])
      : 'work',
    guess: input.oneOf('guess', TIERS),
    seniorModel,
    summary: {
      goal: summary.text('goal'),
      scope: summary.list('scope'),
      verify: summary.optional('verify') ?? undefined,
      notes: summary.optional('notes') ?? undefined
    }
  }
}
