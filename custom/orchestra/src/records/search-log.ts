import { readAnswers, readAsks } from './answers.ts'
import { readDecisions } from './decisions.ts'
import type { Orchestra } from './orchestras.ts'
import { readReviews } from './reviews.ts'

/** Everything kept about one orchestra in the order it happened; `word` narrows it. */
export function searchLog(orchestra: Orchestra, word: string | undefined): unknown {
  const records = [
    ...readDecisions(orchestra.id),
    ...readAnswers(orchestra.id),
    ...readAsks(orchestra.id),
    ...readReviews(orchestra.id)
  ].toSorted((a, b) => a.at.localeCompare(b.at))
  const matching = word
    ? records.filter((record) => JSON.stringify(record).toLowerCase().includes(word.toLowerCase()))
    : records
  return { plan: word ? undefined : orchestra.plan, run: orchestra.run, records: matching }
}
