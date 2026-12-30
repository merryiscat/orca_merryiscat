import { readFileSync } from 'node:fs'
import { assignTask, type AssignRequest } from './assign-task.ts'
import { loadJevSettings } from './judge/jev-settings.ts'
import { ForbiddenFieldError } from './judge/outgoing-state.ts'
import { TIERS } from './rules/assignment.ts'

const EXIT = { ok: 0, failed: 1, badInput: 2 } as const

class BadInputError extends Error {}

function isText(value: unknown): value is string {
  return typeof value === 'string'
}

function parseAssignRequest(text: string): AssignRequest {
  let value: Partial<AssignRequest> | null
  try {
    value = JSON.parse(text)
  } catch {
    throw new BadInputError('input is not JSON')
  }
  const { kind = 'work', summary, guess, seniorModel } = value ?? {}
  if (!['work', 'integrate', 'review', 'judge'].includes(kind)) {
    throw new BadInputError('kind must be work, integrate, review or judge')
  }
  if (!guess || !TIERS.includes(guess)) {
    throw new BadInputError(`guess must be one of ${TIERS.join(', ')}`)
  }
  if (seniorModel !== undefined && !['fable', 'gpt-6.3-astra'].includes(seniorModel)) {
    throw new BadInputError('seniorModel must be fable or gpt-6.3-astra')
  }
  if (typeof summary !== 'object' || summary === null || !isText(summary.goal)) {
    throw new BadInputError('summary.goal is required')
  }
  const { scope, ...texts } = summary
  if (
    !Object.values(texts).every(isText) ||
    (scope !== undefined && !(Array.isArray(scope) && scope.every(isText)))
  ) {
    throw new BadInputError('summary fields must be text, and scope a list of paths')
  }
  return { kind, summary, guess, seniorModel }
}

async function run([command, file, ...rest]: string[]): Promise<number> {
  if (command !== 'assign' || rest.length > 0) {
    throw new BadInputError('usage: orchestra assign [file]   (reads stdin without a file)')
  }
  let text: string
  try {
    text = readFileSync(file ?? 0, 'utf8')
  } catch {
    throw new BadInputError('input could not be read')
  }
  const decision = await assignTask(parseAssignRequest(text), loadJevSettings())
  process.stdout.write(`${JSON.stringify(decision, null, 2)}\n`)
  return EXIT.ok
}

export async function main(argv: string[]): Promise<void> {
  try {
    process.exitCode = await run(argv)
  } catch (error) {
    const badInput = error instanceof BadInputError || error instanceof ForbiddenFieldError
    process.stderr.write(`${error instanceof Error ? error.message : 'unexpected error'}\n`)
    process.exitCode = badInput ? EXIT.badInput : EXIT.failed
  }
}
