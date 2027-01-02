import { assignTask } from './assign-task.ts'
import { startFinal, startReview } from './deliver/ask-review.ts'
import { finalReview } from './deliver/final-review.ts'
import { mergeChildren } from './deliver/merge-children.ts'
import { openPullRequest } from './deliver/open-pull-request.ts'
import { reviewTask } from './deliver/review-task.ts'
import { sendFindings } from './deliver/send-findings.ts'
import { submitWork } from './deliver/submit-work.ts'
import { MAIN_UNIT } from './deliver/unit-tasks.ts'
import { BadInputError, NotNowError, RefusedError } from './errors.ts'
import { parseAssignRequest } from './input/assign-request.ts'
import { Fields, readInput, readJson } from './input/read-input.ts'
import { loadJevSettings } from './judge/jev-settings.ts'
import { ForbiddenFieldError } from './judge/outgoing-state.ts'
import {
  answerQuestion,
  changeAnswer,
  judgeQuestion,
  judgeStopped
} from './mediate/answer-worker.ts'
import { askPerson, blockAnswer, tellAnswer } from './mediate/ask-person.ts'
import { isWriter, PlanError } from './plan/plan.ts'
import { addTasks, savePlan } from './plan/save-plan.ts'
import { appendDecision, isPassed, readDecisions, type TaskResult } from './records/decisions.ts'
import { findOrchestra, findTask } from './records/orchestras.ts'
import { RecordError } from './records/record-files.ts'
import { searchLog } from './records/search-log.ts'
import { callerTask } from './run/caller.ts'
import { finishOrchestra } from './run/finish-orchestra.ts'
import { endDebate, nextDebateRound, startDebate } from './run/debate.ts'
import { openConductor } from './run/open-conductor.ts'
import { dropTask, recordResult, startTask } from './run/start-task.ts'
import { findUnplanned, handOver, resumeOrchestra, stopOrchestra } from './run/steer-orchestra.ts'
import { tidyOrchestra } from './run/tidy-workers.ts'

const EXIT = { failed: 1, badInput: 2, notNow: 3, notRecorded: 4, refused: 5 } as const
const RESULTS: readonly TaskResult[] = ['succeeded', 'failed', 'rejected']

type Args = (string | undefined)[]
type Command = { takes: string; run: (...args: Args) => unknown }

function fields(file: string | undefined, ...known: string[]): Fields {
  return new Fields(readJson(file), known)
}

function finishTask(reference: string | undefined, value: string | undefined, reason?: string) {
  const { orchestra, task } = findTask(reference)
  const result = RESULTS.find((known) => known === value)
  if (!result) {
    throw new BadInputError(`result must be one of ${RESULTS.join(', ')}`)
  }
  if (result === 'succeeded' && isWriter(task)) {
    throw new BadInputError(`${task.id} changes files, so review decides whether it succeeded`)
  }
  if (result === 'succeeded' && task.reviews) {
    throw new BadInputError(`${task.id} is over once it has recorded its verdict`)
  }
  return recordResult(orchestra, task.id, result, reason ?? null)
}

function pickAttempt(reference: string | undefined, reason: string | undefined) {
  const { orchestra, task } = findTask(reference)
  if (!task.rival || !reason) {
    throw new BadInputError('pick needs one of several attempts and a reason')
  }
  const records = readDecisions(orchestra.id)
  const missing = [task.id, task.rival].find((id) => !isPassed(records, id))
  if (missing) {
    throw new NotNowError(`${missing} has not passed yet; compare first, then pick`)
  }
  return appendDecision({ kind: 'picked', orchestra: orchestra.id, task: task.id, reason })
}

const COMMANDS: Record<string, Command> = {
  open: {
    takes: '<workspace> [request file]',
    run: (workspace, file) => {
      const request = workspace ? readInput(file).trim() : ''
      if (!workspace || !request) {
        throw new BadInputError('open needs a workspace and a request')
      }
      return openConductor(workspace, request)
    }
  },
  plan: { takes: '[plan file]', run: (file) => savePlan(readJson(file)) },
  add: {
    takes: '<orchestra> [file with a list of tasks]',
    run: (id, file) => addTasks(findOrchestra(id), readJson(file))
  },
  start: {
    takes: '<orchestra>/<task>',
    run: (reference) => {
      const { orchestra, task } = findTask(reference)
      if (task.reviews) {
        throw new BadInputError(`${task.id} is started with start-review or start-final`)
      }
      return startTask(orchestra, task)
    }
  },
  result: {
    takes: '<orchestra>/<task> <succeeded|failed|rejected> [reason]',
    run: finishTask
  },
  drop: {
    takes: '<orchestra>/<task> <reason>',
    run: (reference, reason) => {
      const { orchestra, task } = findTask(reference)
      if (!reason) {
        throw new BadInputError('drop needs a reason')
      }
      return dropTask(orchestra, task.id, reason)
    }
  },
  'judge-question': {
    takes: '<orchestra> <message id> [design]',
    run: (id, message, design) =>
      judgeQuestion(findOrchestra(id), message ?? '', design === 'design')
  },
  'judge-stopped': {
    takes: '<orchestra>/<task> [question]',
    run: (reference, confirmed) => {
      const { orchestra, task } = findTask(reference)
      return judgeStopped(orchestra, task.id, confirmed === 'question')
    }
  },
  answer: {
    takes: '<judgement> [file: answer, reason, by, otherAnswer, otherBy, debate, scope]',
    run: (scope, file) =>
      answerQuestion(
        scope ?? '',
        fields(file, 'answer', 'reason', 'by', 'otherAnswer', 'otherBy', 'debate', 'scope')
      )
  },
  ask: {
    takes: '<orchestra>/<task> [file: question, recommend, options, why, judgement]',
    run: (reference, file) => {
      const { orchestra, task } = findTask(reference)
      return askPerson(
        orchestra,
        task.id,
        fields(file, 'question', 'recommend', 'options', 'why', 'judgement')
      )
    }
  },
  block: {
    takes: '<orchestra>/<task> [file: message, question, answer, options, why]',
    run: (reference, file) => {
      const { orchestra, task } = findTask(reference)
      return blockAnswer(
        orchestra,
        task.id,
        fields(file, 'message', 'dispatch', 'question', 'answer', 'options', 'why')
      )
    }
  },
  tell: {
    takes: "<question> [file with the person's answer]",
    run: (ask, file) => tellAnswer(ask ?? '', readInput(file))
  },
  change: {
    takes: '<answer> [file: answer, how, reason, scope]',
    run: (answer, file) =>
      changeAnswer(answer ?? '', fields(file, 'answer', 'how', 'reason', 'scope'))
  },
  'start-review': {
    takes: '<orchestra>/<task> [what was decided since its last verdict]',
    run: (reference, note) => {
      const { orchestra, task } = findTask(reference)
      return startReview(orchestra, task, note?.trim() || null)
    }
  },
  submit: {
    takes: '<orchestra>/<task> [stuck]',
    run: async (reference, word) => {
      const { orchestra, task } = findTask(reference)
      return submitWork(orchestra, task, await callerTask(orchestra), word?.trim() || null)
    }
  },
  'send-findings': {
    takes: '<orchestra>[/<task>]',
    run: (reference) => {
      const [id, unit = MAIN_UNIT] = (reference ?? '').split('/')
      return sendFindings(findOrchestra(id), unit)
    }
  },
  review: {
    takes: '<orchestra>/<task> [file: verdict, findings (severity, text), evidence, by]',
    run: async (reference, file) => {
      const { orchestra, task } = findTask(reference)
      const input = fields(file, 'verdict', 'findings', 'evidence', 'by')
      return reviewTask(orchestra, task, input, await callerTask(orchestra))
    }
  },
  pick: { takes: '<orchestra>/<attempt> <reason>', run: pickAttempt },
  merge: { takes: '<orchestra>', run: (id) => mergeChildren(findOrchestra(id)) },
  'start-final': {
    takes: '<orchestra>[/<independent task>] [what was decided since its last verdict]',
    run: (reference, note) => {
      const [id, unit = MAIN_UNIT] = (reference ?? '').split('/')
      return startFinal(findOrchestra(id), unit, note?.trim() || null)
    }
  },
  final: {
    takes:
      '<orchestra>[/<independent task>] [file: by, verdict, findings (severity, text), evidence]',
    run: async (reference, file) => {
      const [id, unit = MAIN_UNIT] = (reference ?? '').split('/')
      const orchestra = findOrchestra(id)
      const input = fields(file, 'by', 'verdict', 'findings', 'evidence')
      return finalReview(orchestra, unit, input, await callerTask(orchestra))
    }
  },
  pr: {
    takes: '<orchestra>[/<independent task>] [file: title, body]',
    run: (reference, file) => {
      const [id, unit = MAIN_UNIT] = (reference ?? '').split('/')
      return openPullRequest(findOrchestra(id), unit, fields(file, 'title', 'body'))
    }
  },
  debate: {
    takes: '<orchestra> [file: topic, criteria]',
    run: (id, file) => startDebate(findOrchestra(id), fields(file, 'topic', 'criteria'))
  },
  'debate-next': { takes: '<debate>', run: (id) => nextDebateRound(id ?? '') },
  'debate-end': {
    takes: '<debate> [file: agreed, conclusion, common, open, needed]',
    run: (id, file) =>
      endDebate(id ?? '', fields(file, 'agreed', 'conclusion', 'common', 'open', 'needed'))
  },
  done: {
    takes: '<orchestra> [file: summary, checked, left]',
    run: (id, file) =>
      finishOrchestra(findOrchestra(id), fields(file, 'summary', 'checked', 'left'))
  },
  tidy: { takes: '<orchestra>', run: (id) => tidyOrchestra(findOrchestra(id)) },
  stop: { takes: '<orchestra>', run: (id) => stopOrchestra(findOrchestra(id)) },
  resume: { takes: '<orchestra>', run: (id) => resumeOrchestra(findOrchestra(id)) },
  handover: {
    takes: '<orchestra> [fable|opus]',
    run: (id, model) => {
      if (model !== undefined && model !== 'fable' && model !== 'opus') {
        throw new BadInputError('handover takes fable or opus, or no model after planning')
      }
      return handOver(findOrchestra(id), model)
    }
  },
  audit: { takes: '<orchestra>', run: (id) => findUnplanned(findOrchestra(id)) },
  log: { takes: '<orchestra> [word]', run: (id, word) => searchLog(findOrchestra(id), word) },
  assign: {
    takes: '[task file]',
    run: (file) => assignTask(parseAssignRequest(readJson(file)), loadJevSettings())
  }
}

function usage(): string {
  const lines = Object.entries(COMMANDS).map(([name, { takes }]) => `  orchestra ${name} ${takes}`)
  return `usage:\n${lines.join('\n')}\nA missing file means stdin.`
}

function exitCodeOf(error: unknown): number {
  if (
    error instanceof BadInputError ||
    error instanceof ForbiddenFieldError ||
    error instanceof PlanError
  ) {
    return EXIT.badInput
  }
  if (error instanceof NotNowError) {
    return EXIT.notNow
  }
  if (error instanceof RefusedError) {
    return EXIT.refused
  }
  return error instanceof RecordError ? EXIT.notRecorded : EXIT.failed
}

export async function main([name = '', ...args]: string[]): Promise<void> {
  try {
    const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined
    if (!command || args.length > 3) {
      throw new BadInputError(usage())
    }
    process.stdout.write(`${JSON.stringify(await command.run(...args), null, 2)}\n`)
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : 'unexpected error'}\n`)
    process.exitCode = exitCodeOf(error)
  }
}
