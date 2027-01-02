import type { OrchestrationDb } from '../../orchestration/db/orchestration-db'
import { OrchestrationError } from '../../orchestration/orchestration-error'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { conductorSession } from './orchestra-chats'
import {
  readAnswers,
  readAsks,
  readDecisions,
  readOrchestras,
  readReviews,
  taskOfDispatch,
  type AnswerRecord,
  type AskRecord
} from './orchestra-records'
import { runDispatcher } from './run-dispatcher'

// What custom/orchestra/src/run/worker-mail.ts sends while an answer is being settled.
const WAITING = [
  '사용자에게 묻고 있다. 답이 오면 전한다. 그때까지 기다린다.',
  '답을 정하고 있다. 정해지면 전한다. 그때까지 기다린다.'
]

type Question = { message: string | null; text: string; options: string[] }
type Mail = { dispatch: string; body: string }

function same(recorded: string, sent: string): boolean {
  return recorded.trim() === sent.trim()
}

function questionOptions(payload: string | null | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(payload ?? '')
    const options =
      typeof parsed === 'object' && parsed !== null && 'options' in parsed ? parsed.options : null
    return Array.isArray(options) ? options.filter((option) => typeof option === 'string') : []
  } catch {
    return []
  }
}

/** The dispatcher writes an answer down before it sends it, so a judged answer is always on record. */
function refusalOf(
  { message }: Question,
  body: string,
  answers: readonly AnswerRecord[],
  asks: readonly AskRecord[]
): string | null {
  const opened = new Set(
    asks.flatMap((ask) => (ask.kind === 'open' && ask.message === message ? ask.id : []))
  )
  if (asks.some((ask) => ask.kind === 'closed' && opened.has(ask.of) && same(ask.answer, body))) {
    return null
  }
  const scopes = answers.filter((record) => record.kind === 'scope' && record.message === message)
  const outside = scopes.some((scope) => scope.kind === 'scope' && !scope.inside)
  const judged = answers.some(
    (record) =>
      record.kind === 'answer' &&
      same(record.answer, body) &&
      (record.by === 'person' ||
        (record.message === message &&
          scopes.some((s) => s.kind === 'scope' && s.id === record.scope && s.inside)))
  )
  return judged ? null : outside ? '맡긴 범위 밖의 답' : '판정을 거치지 않은 답'
}

async function check(
  runtime: Pick<OrcaRuntimeService, 'parts'>,
  mail: Mail,
  asked: (
    answers: readonly AnswerRecord[],
    asks: readonly AskRecord[],
    task: string
  ) => Question | null
): Promise<void> {
  const owner = taskOfDispatch(await readDecisions(), mail.dispatch)
  if (!owner) {
    return
  }
  const [orchestras, allAnswers, allAsks] = await Promise.all([
    readOrchestras(),
    readAnswers(),
    readAsks()
  ])
  const answers = allAnswers.filter((record) => record.orchestra === owner.orchestra)
  const asks = allAsks.filter((record) => record.orchestra === owner.orchestra)
  const question = asked(answers, asks, owner.task)
  const why = question && refusalOf(question, mail.body, answers, asks)
  if (!question || !why) {
    return
  }
  const orchestra = orchestras.find(({ id }) => id === owner.orchestra)
  const conductor =
    orchestra && conductorSession(runtime.parts.orchestration.getOrchestrationDb(), orchestra.run)
  if (conductor) {
    const { message, text, options } = question
    await runDispatcher(
      conductor,
      ['block', `${owner.orchestra}/${owner.task}`],
      JSON.stringify({
        message,
        dispatch: mail.dispatch,
        question: text,
        answer: mail.body,
        options,
        why
      })
    )
  }
  throw new OrchestrationError(
    'answer_not_judged',
    `${why}: 답을 보내지 않았고, 질문은 사용자에게 넘겼다. 사용자가 답하면 작업자에게 바로 전해진다.`,
    { effectsApplied: false }
  )
}

/** `orca orchestration reply` to a question of a worker the dispatcher started. */
export async function requireJudgedReply(
  runtime: Pick<OrcaRuntimeService, 'parts'>,
  original: { id: string; body: string; payload: string | null },
  question: { dispatch_id: string; status: string },
  body: string
): Promise<void> {
  if (question.status === 'pending') {
    await check(runtime, { dispatch: question.dispatch_id, body }, () => ({
      message: original.id,
      text: original.body,
      options: questionOptions(original.payload)
    }))
  }
}

function pendingQuestion(db: OrchestrationDb, dispatch: string): Question | null {
  const id = db.questions.listPendingQuestionIdsForDispatch(dispatch).at(-1)
  const message = id ? db.inbox.getMessageById(id) : undefined
  return message
    ? { message: message.id, text: message.body, options: questionOptions(message.payload) }
    : null
}

/** A worker that asked in plain text and stopped, and was not answered since. */
function writtenQuestion(
  answers: readonly AnswerRecord[],
  asks: readonly AskRecord[],
  task: string,
  dispatch: string
): Question | null {
  const scope = answers.findLast(
    (record) => record.kind === 'scope' && record.message === null && record.dispatch === dispatch
  )
  if (scope?.kind !== 'scope') {
    return null
  }
  const opened = new Set(
    asks.flatMap((ask) =>
      ask.kind === 'open' && ask.task === task && ask.message === null && ask.at > scope.at
        ? ask.id
        : []
    )
  )
  const settled =
    answers.some((record) => record.kind === 'answer' && record.scope === scope.id) ||
    asks.some((ask) => ask.kind === 'closed' && opened.has(ask.of))
  return settled ? null : { message: null, text: scope.question, options: [] }
}

/** Mail that would reach a waiting worker as its answer. Anything else to a worker passes. */
export async function requireJudgedSend(
  runtime: Pick<OrcaRuntimeService, 'parts'>,
  to: string,
  body: string | undefined
): Promise<void> {
  if (!to.startsWith('dispatch:') || !body || WAITING.some((text) => same(body, text))) {
    return
  }
  const dispatch = to.slice('dispatch:'.length)
  const reviews = await readReviews()
  if (
    reviews.some(
      (record) =>
        (record.kind !== 'review' && record.sides.some((side) => side.dispatch === dispatch)) ||
        (record.kind === 'review' &&
          record.findings.length > 0 &&
          record.findings.every((finding) => body.includes(finding)))
    )
  ) {
    return
  }
  const db = runtime.parts.orchestration.getOrchestrationDb()
  await check(
    runtime,
    { dispatch, body },
    (answers, asks, task) =>
      pendingQuestion(db, dispatch) ?? writtenQuestion(answers, asks, task, dispatch)
  )
}
