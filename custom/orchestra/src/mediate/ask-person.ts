import { BadInputError, NotNowError } from '../errors.ts'
import type { Fields } from '../input/read-input.ts'
import { appendAsk, openAsks, readAnswers, readAsks, type ScopeRecord } from '../records/answers.ts'
import { appendDecision, currentDispatch, readDecisions } from '../records/decisions.ts'
import { findOrchestra, type Orchestra } from '../records/orchestras.ts'
import { replyTo, sendToWorker, tellWaiting } from '../run/worker-mail.ts'

export async function askPerson(
  orchestra: Orchestra,
  task: string,
  input: Fields
): Promise<unknown> {
  const judgement = input.optional('judgement')
  const scope = readAnswers(orchestra.id).find(
    (record): record is ScopeRecord => record.kind === 'scope' && record.id === judgement
  )
  if (judgement && scope?.task !== task) {
    throw new BadInputError(`${judgement} is not a judgement of a question from ${task}`)
  }
  const message = scope?.message ?? null
  const ask = appendAsk({
    kind: 'open',
    orchestra: orchestra.id,
    task,
    message,
    question: input.text('question'),
    recommend: input.text('recommend'),
    options: input.list('options'),
    why: input.text('why')
  })
  if (scope && message) {
    await tellWaiting(orchestra.run, scope.dispatch, message)
  }
  return { ask: ask.id, next: 'write the question in this chat and end your turn' }
}

/** Passes on what the person answered. */
export async function tellAnswer(askId: string, answer: string): Promise<unknown> {
  const asks = readAsks()
  const ask = openAsks(asks).find(({ id }) => id === askId)
  if (!ask) {
    const closed = asks.find((record) => record.kind === 'closed' && record.of === askId)
    throw closed
      ? new NotNowError(`${askId} is already answered`)
      : new BadInputError(`no question ${askId}`)
  }
  if (!answer.trim()) {
    throw new BadInputError('the answer is empty')
  }
  const orchestra = findOrchestra(ask.orchestra)
  const { task } = ask
  if (ask.message) {
    await replyTo(orchestra.run, ask.message, answer)
  } else {
    const dispatch = currentDispatch(readDecisions(orchestra.id), task)
    if (dispatch) {
      const next = await sendToWorker(orchestra.run, dispatch, '사용자의 답', answer)
      if (next !== dispatch) {
        appendDecision({
          kind: 'follow_up',
          orchestra: orchestra.id,
          task,
          dispatch: next,
          before: dispatch,
          why: 'person_answered'
        })
      }
    }
  }
  return appendAsk({ kind: 'closed', orchestra: orchestra.id, task, of: ask.id, answer })
}
