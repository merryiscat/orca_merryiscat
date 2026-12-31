import { NotNowError } from '../errors.ts'
import type { Fields } from '../input/read-input.ts'
import { appendDecision, isPassed, readDecisions } from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'
import { reasonOf, tidyOrchestra } from './tidy-workers.ts'

/** Orca draws this block as the report card, with the pull requests and answers from the records. */
function reportBlock(orchestra: string, done: string): string {
  return ['```orchestra-report', `${orchestra}/${done}`, '```'].join('\n')
}

/** Marks the end the person is told about, then tidies up. A failed tidy never undoes the end. */
export async function finishOrchestra(orchestra: Orchestra, input: Fields): Promise<unknown> {
  const summary = input.text('summary')
  const checked = input.list('checked')
  const left = input.optional('left')
  const records = readDecisions(orchestra.id)
  // Attempts that lost a comparison never pass.
  const open = orchestra.plan.tasks.filter(({ id, rival }) => !rival && !isPassed(records, id))
  if (open.length > 0 && !left) {
    throw new NotNowError(
      `not finished: ${open.map(({ id }) => id).join(', ')}; say what is left and why in left`
    )
  }
  const { id } = appendDecision({
    kind: 'done',
    orchestra: orchestra.id,
    summary,
    checked,
    left
  })
  const tidied = await tidyOrchestra(orchestra).catch((error: unknown) => ({
    error: reasonOf(error)
  }))
  return { report: reportBlock(orchestra.id, id), tidied, next: 'put report in this chat as it is' }
}
