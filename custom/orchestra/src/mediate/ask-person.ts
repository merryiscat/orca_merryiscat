import { BadInputError, NotNowError } from '../errors.ts'
import type { Fields } from '../input/read-input.ts'
import {
  appendAnswer,
  appendAsk,
  openAsks,
  readAnswers,
  readAsks,
  type OpenAsk,
  type ScopeRecord
} from '../records/answers.ts'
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
  const already = message && openAsks(readAsks(orchestra.id)).find((ask) => ask.message === message)
  if (already) {
    return { ask: already.id, next: 'already asked; end your turn' }
  }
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
  // One judged outside was told when it was judged.
  if (scope?.inside && message) {
    await tellWaiting(orchestra.run, scope.dispatch, message, 'person')
  }
  return { ask: ask.id, next: 'write the question in this chat and end your turn' }
}

async function sendAnswer(orchestra: Orchestra, ask: OpenAsk, answer: string): Promise<void> {
  if (ask.message) {
    await replyTo(orchestra.run, ask.message, answer)
    return
  }
  const { task } = ask
  const dispatch = currentDispatch(readDecisions(orchestra.id), task)
  if (!dispatch) {
    return
  }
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

/** Passes on what the person answered. */
export async function tellAnswer(askId: string, answer: string): Promise<unknown> {
  const asks = readAsks()
  const ask = openAsks(asks).find(({ id }) => id === askId)
  if (!ask) {
    const answered = asks.some((record) => record.kind === 'closed' && record.of === askId)
    throw answered
      ? new NotNowError(`${askId} is already answered`)
      : new BadInputError(`no question ${askId}`)
  }
  if (!answer.trim()) {
    throw new BadInputError('the answer is empty')
  }
  const orchestra = findOrchestra(ask.orchestra)
  const { task } = ask
  // Recorded first: the server lets an answer through only when it finds it here.
  const closed = appendAsk({
    kind: 'closed',
    orchestra: orchestra.id,
    task,
    of: ask.id,
    answer: answer.trim()
  })
  try {
    await sendAnswer(orchestra, ask, answer.trim())
  } catch (error) {
    const detail = error instanceof Error ? error.message.slice(0, 500) : 'unknown'
    appendAsk({ kind: 'undelivered', orchestra: orchestra.id, task, of: ask.id, detail })
    throw error
  }
  return closed
}

/** An answer the server stopped because nobody had judged it. The person decides instead. */
export async function blockAnswer(
  orchestra: Orchestra,
  task: string,
  input: Fields
): Promise<unknown> {
  const message = input.optional('message')
  const question = input.text('question')
  const answer = input.text('answer')
  const why = input.text('why')
  const dispatch = input.text('dispatch')
  appendAnswer({
    kind: 'blocked',
    orchestra: orchestra.id,
    task,
    scope: null,
    why,
    message,
    answer
  })
  const already = openAsks(readAsks(orchestra.id)).find(
    (ask) => ask.task === task && ask.message === message
  )
  if (already) {
    return already
  }
  const ask = appendAsk({
    kind: 'open',
    orchestra: orchestra.id,
    task,
    message,
    question,
    recommend: answer,
    options: input.list('options'),
    why: ''
  })
  if (message) {
    // Without this Orca tells the worker to decide by itself once the conductor's turn ends.
    await tellWaiting(orchestra.run, dispatch, message, 'person')
  }
  return ask
}
