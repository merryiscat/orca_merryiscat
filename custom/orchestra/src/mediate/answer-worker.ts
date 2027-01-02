import { BadInputError, NotNowError, RefusedError } from '../errors.ts'
import type { Fields } from '../input/read-input.ts'
import { loadJevSettings } from '../judge/jev-settings.ts'
import { concurrentPairs, isWriter } from '../plan/plan.ts'
import { normalizeScope, sharedScopes } from '../plan/scope-overlap.ts'
import {
  appendAnswer,
  readAnswers,
  scopeOf,
  type AnswerRecord,
  type ScopeRecord,
  type SideAnswer
} from '../records/answers.ts'
import {
  appendDecision,
  currentDispatch,
  isMerged,
  isPassed,
  lastOf,
  readDecisions,
  workspacePath,
  type DecisionRecord
} from '../records/decisions.ts'
import { findOrchestra, type Orchestra } from '../records/orchestras.ts'
import { readReviews, reviewsOf } from '../records/reviews.ts'
import { otherClaude } from '../rules/assignment.ts'
import { gitSucceeds, headCommit } from '../run/git.ts'
import {
  findQuestion,
  lastWords,
  replyTo,
  sendToWorker,
  tellWaiting,
  workerOutcome
} from '../run/worker-mail.ts'
import { loadSettings } from '../settings/orchestra-settings.ts'
import { judgeAgreement, judgeEnding, judgeScope, UNLIKELY } from './scope-judgement.ts'

/** Only workers this orchestra started: the person answers the agents they opened themselves. */
function taskOfDispatch(records: readonly DecisionRecord[], dispatch: string): string {
  const owner = records.find(
    (record) =>
      (record.kind === 'started' || record.kind === 'follow_up') && record.dispatch === dispatch
  )
  if (!owner || !('task' in owner)) {
    throw new RefusedError(`${dispatch} was not started by this orchestra; its person answers it`)
  }
  return owner.task
}

function dispatchOfTask(records: readonly DecisionRecord[], task: string): string {
  const dispatch = currentDispatch(records, task)
  if (!dispatch) {
    throw new NotNowError(`${task} has not started`)
  }
  return dispatch
}

async function recordScope(
  orchestra: Orchestra,
  asked: { task: string; message: string | null; dispatch: string; question: string },
  design: boolean
): Promise<unknown> {
  const judged = await judgeScope(asked.question, loadSettings(), loadJevSettings(), design)
  const scope = appendAnswer({
    kind: 'scope',
    orchestra: orchestra.id,
    ...asked,
    design,
    ...judged
  })
  if (asked.message && (design || !scope.inside)) {
    const on = scope.inside ? 'second' : 'person'
    await tellWaiting(orchestra.run, asked.dispatch, asked.message, on)
  }
  const describes =
    !scope.inside && !design && judged.judge?.ok === true && judged.judge.p.acts <= UNLIKELY
  return {
    scope: scope.id,
    task: asked.task,
    question: asked.question,
    inside: scope.inside,
    touches: scope.touches,
    next: scope.inside ? 'answer' : 'ask',
    ...(describes && {
      or: 'judge-question again with design, only if it decides how the program will behave and nothing that exists now is deleted, sent out, paid for or revealed'
    })
  }
}

export async function judgeQuestion(
  orchestra: Orchestra,
  message: string,
  design: boolean
): Promise<unknown> {
  const mail = await findQuestion(orchestra.run, message)
  const task = taskOfDispatch(readDecisions(orchestra.id), mail.dispatch)
  return recordScope(
    orchestra,
    { task, message, dispatch: mail.dispatch, question: mail.body },
    design
  )
}

/** For a worker that wrote its question as plain text and stopped. */
export async function judgeStopped(
  orchestra: Orchestra,
  task: string,
  confirmed: boolean
): Promise<unknown> {
  const dispatch = dispatchOfTask(readDecisions(orchestra.id), task)
  const words = await lastWords(dispatch)
  if (!words) {
    throw new NotNowError(`${task} has written nothing yet`)
  }
  const { ending, judge } = confirmed
    ? { ending: 'question' as const, judge: null }
    : await judgeEnding(words, loadJevSettings())
  if (ending !== 'question') {
    return { ending, judge, text: words, next: ending === 'unclear' ? 'read it yourself' : null }
  }
  return recordScope(orchestra, { task, message: null, dispatch, question: words }, false)
}

function findScope(id: string): ScopeRecord {
  const scope = readAnswers().find(
    (record): record is ScopeRecord => record.kind === 'scope' && record.id === id
  )
  if (!scope) {
    throw new RefusedError(`no judgement ${id}: a question is judged before it is answered`)
  }
  return scope
}

/** Records first, so an answer that reached a worker can always be found and changed. */
async function deliver(
  orchestra: Orchestra,
  entry: Omit<AnswerRecord, 'v' | 'id' | 'at' | 'kind' | 'taskState' | 'commit' | 'changes'>,
  to: { dispatch: string; message: string | null },
  changes: string | null
): Promise<AnswerRecord> {
  const records = readDecisions(orchestra.id)
  const path = workspacePath(records, entry.task)
  const taskState = await workerOutcome(to.dispatch).then(
    ({ outcome }) => outcome,
    () => 'unknown'
  )
  const saved = appendAnswer({
    kind: 'answer',
    ...entry,
    changes,
    taskState,
    commit: path ? await headCommit(path).catch(() => null) : null
  })
  try {
    if (to.message) {
      await replyTo(orchestra.run, to.message, entry.answer)
    } else {
      const next = await sendToWorker(orchestra.run, to.dispatch, '질문의 답', entry.answer)
      if (next !== to.dispatch || changes) {
        appendDecision({
          kind: 'follow_up',
          orchestra: orchestra.id,
          task: entry.task,
          dispatch: next,
          before: to.dispatch,
          why: changes ? 'answer_changed' : 'answer'
        })
      }
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message.slice(0, 500) : 'unknown'
    appendAnswer({
      kind: 'undelivered',
      orchestra: orchestra.id,
      task: entry.task,
      of: saved.id,
      detail
    })
    throw error
  }
  return saved
}

/** Paths an answer adds to what its task may edit; none that work running alongside may edit too. */
function widenedScope({ id, plan }: Orchestra, taskId: string, asked: readonly string[]): string[] {
  const paths = asked.map((entry) => {
    const path = normalizeScope(entry)
    if (path === null) {
      throw new BadInputError(`scope: ${entry} is not a path inside the repository`)
    }
    return path
  })
  const task = plan.tasks.find((one) => one.id === taskId)
  if (paths.length === 0 || !task) {
    return []
  }
  if (!isWriter(task)) {
    throw new BadInputError(`scope: ${taskId} edits nothing`)
  }
  const records = readDecisions(id)
  for (const pair of concurrentPairs(plan.tasks)) {
    const other = pair.find((one) => one.id !== taskId)
    const isRival = task.rival !== undefined && task.rival === other?.rival
    if (!other || !pair.includes(task) || !isWriter(other) || other.repo !== task.repo || isRival) {
      continue
    }
    if (isMerged(records, other.id)) {
      continue
    }
    const shared = sharedScopes(paths, scopeOf(id, other))
    if (shared.length > 0) {
      throw new RefusedError(
        `scope: ${other.id} runs alongside ${taskId} and may edit ${shared.join(', ')}; let one of them wait for the other, or leave that path to ${other.id}`
      )
    }
  }
  return [...new Set(paths)]
}

function widenedText(paths: readonly string[]): string {
  const listed = paths.map((path) => `- ${path || '저장소 전체'}`).join('\n')
  return `\n\n이 답으로 아래도 고칠 수 있는 곳에 든다.\n${listed}`
}

export async function answerQuestion(scopeId: string, input: Fields): Promise<unknown> {
  const scope = findScope(scopeId)
  const block = (why: string): never => {
    const { orchestra, task } = scope
    appendAnswer({ kind: 'blocked', orchestra, task, scope: scope.id, why })
    throw new RefusedError(`${why}; ask the person instead`)
  }
  if (!scope.inside) {
    block('the question is outside what was handed over')
  }
  const records = readAnswers(scope.orchestra)
  const undelivered = new Set(
    records.flatMap((record) => (record.kind === 'undelivered' ? record.of : []))
  )
  if (records.some((r) => r.kind === 'answer' && r.scope === scope.id && !undelivered.has(r.id))) {
    throw new NotNowError(`${scope.id} is already answered; use change`)
  }
  const answer = input.text('answer')
  const reason = input.text('reason')
  const by = input.optional('by') ?? 'fable'
  const debate = input.optional('debate')
  const widens = widenedScope(findOrchestra(scope.orchestra), scope.task, input.list('scope'))
  const second = input.optional('otherAnswer')
  const other: SideAnswer | null = second
    ? { by: input.optional('otherBy') ?? otherClaude(by), answer: second }
    : null
  if (scope.design && !other) {
    throw new NotNowError('a design question needs a second answer: otherAnswer, otherBy')
  }
  const agreement = other ? await judgeAgreement(answer, other.answer, loadJevSettings()) : null
  if (agreement && !agreement.same) {
    const settled = reviewsOf(readReviews(scope.orchestra), 'debate_end').some(
      (end) => end.of === debate && end.agreed
    )
    if (!settled) {
      return { sent: false, agreement, next: 'debate, then answer again with debate' }
    }
  }
  const { orchestra, task, question, dispatch, message } = scope
  const saved = await deliver(
    findOrchestra(orchestra),
    {
      orchestra,
      task,
      scope: scope.id,
      message,
      question,
      // In the text itself, so the worker and the reviewer read the same words as the record.
      answer: widens.length > 0 ? answer + widenedText(widens) : answer,
      reason,
      by,
      other,
      agreement,
      debate,
      how: null,
      ...(widens.length > 0 && { widens })
    },
    { dispatch, message },
    null
  )
  return { sent: true, answer: saved.id }
}

/** The person wants an earlier answer to be different. The first record stays. */
export async function changeAnswer(answerId: string, input: Fields): Promise<unknown> {
  const before = readAnswers().find(
    (record): record is AnswerRecord => record.kind === 'answer' && record.id === answerId
  )
  if (!before) {
    throw new BadInputError(`no answer ${answerId}`)
  }
  const orchestra = findOrchestra(before.orchestra)
  const records = readDecisions(orchestra.id)
  const path = workspacePath(records, before.task)
  if (!path || !(await gitSucceeds(path, 'rev-parse', 'HEAD'))) {
    // Its workspace was cleaned up after the pull request, so there is no worker to go back to.
    return { sent: false, task: before.task, next: 'add a task that makes the change' }
  }
  const { task, question } = before
  const answer = input.text('answer')
  const widens = widenedScope(orchestra, before.task, input.list('scope'))
  const text = `앞서 준 답을 바꾼다.\n\n질문: ${question}\n앞의 답: ${before.answer}\n새 답: ${answer}\n\n이 답과 무관한 것은 그대로 둔다.`
  const saved = await deliver(
    orchestra,
    {
      orchestra: orchestra.id,
      task,
      scope: null,
      message: null,
      question,
      answer: widens.length > 0 ? text + widenedText(widens) : text,
      reason: input.optional('reason') ?? '사용자가 바꿈',
      by: 'person',
      other: null,
      agreement: null,
      debate: null,
      how: input.text('how'),
      ...(widens.length > 0 && { widens })
    },
    { dispatch: dispatchOfTask(records, task), message: null },
    before.id
  )
  const wasPassed = isPassed(records, task)
  return {
    sent: true,
    answer: saved.id,
    where: lastOf(records, task, 'assign')?.where,
    next: wasPassed ? 'review, merge and final again' : 'review when it reports'
  }
}
