import type {
  OrchestraAsk,
  OrchestraChat,
  OrchestraReport,
  OrchestraTaskState
} from '#shared/custom/orchestra-chats'
import type { OrchestrationDb } from '../../orchestration/db/orchestration-db'
import { currentRunCoordinatorOrcaSessionId } from '../../orchestration/db/runs/run-coordinator-orca-session'
import {
  workerDockSourceOfSession,
  workerDockSourceSessions
} from '../../orchestration/dock/worker-dock-source'
import type { OrcaRuntimeService } from '../../orca-runtime'
import {
  isStopped,
  openAsks,
  readAnswers,
  readAsks,
  readDecisions,
  readOrchestras,
  type AnswerRecord,
  type AskRecord,
  type DecisionRecord,
  type OpenAskRecord,
  type OrchestraRecord
} from './orchestra-records'

type PlanTask = OrchestraRecord['plan']['tasks'][number]

const WORK_KINDS = new Set<string>(['started', 'follow_up', 'tasks_added'])

function dispatchState(db: OrchestrationDb, dispatch: string): OrchestraTaskState {
  const status = db.dispatches.getDispatchContextById(dispatch)?.status
  if (status === 'pending' || status === 'dispatched') {
    return 'working'
  }
  if (status === 'completed') {
    return 'done'
  }
  const worker = db.workerDispatches.getWorkerDispatch(dispatch)?.state
  return worker === 'stopped' || worker === 'abandoned' ? 'stopped' : 'failed'
}

function taskState(
  db: OrchestrationDb,
  records: readonly DecisionRecord[],
  asked: boolean
): OrchestraTaskState {
  if (asked) {
    return 'asks'
  }
  const stopped = isStopped(records)
  const last = records.findLast(({ kind }) => kind !== 'stopped' && kind !== 'resumed')
  if (last?.kind === 'started' || last?.kind === 'follow_up') {
    return dispatchState(db, last.dispatch)
  }
  if (last?.kind === 'result' && last.result === 'succeeded') {
    return 'done'
  }
  if (stopped) {
    return 'stopped'
  }
  if (last?.kind === 'start_failed' || (last?.kind === 'result' && last.result === 'failed')) {
    return 'failed'
  }
  return last ? 'working' : 'waiting'
}

/** A question whose worker was answered or ended some other way has nothing left to ask. */
function stillAsks(db: OrchestrationDb, ask: OpenAskRecord): boolean {
  return ask.message === null || db.questions.getQuestion(ask.message)?.status === 'pending'
}

function askCard(ask: OpenAskRecord): OrchestraAsk {
  const { id, question, why, recommend, options } = ask
  return { id, question, why, answers: [...new Set([recommend, ...options])] }
}

function pullRequestLabel(url: string): string {
  const [, repo, number] = /\/([^/]+)\/pull\/(\d+)/.exec(url) ?? []
  return repo ? `${repo} #${number}` : url
}

function reportsOf(
  orchestra: OrchestraRecord,
  records: readonly DecisionRecord[],
  answers: readonly AnswerRecord[]
): OrchestraReport[] {
  return records.flatMap((done) => {
    if (done.kind !== 'done') {
      return []
    }
    const before = answers.filter(({ at }) => at <= done.at)
    const replaced = new Set(
      before.flatMap((record) =>
        record.kind === 'undelivered'
          ? record.of
          : record.kind === 'answer'
            ? (record.changes ?? [])
            : []
      )
    )
    const urls = records.flatMap((record) =>
      record.kind === 'pr' && record.at <= done.at ? record.url : []
    )
    return {
      id: `${orchestra.id}/${done.id}`,
      goal: orchestra.plan.goal,
      summary: done.summary,
      left: done.left,
      checked: done.checked,
      pullRequests: [...new Set(urls)].map((url) => ({ label: pullRequestLabel(url), url })),
      decided: before.flatMap((record) =>
        record.kind === 'answer' && record.by !== 'person' && !replaced.has(record.id)
          ? { question: record.question, answer: record.answer }
          : []
      )
    }
  })
}

/** A change asked for after the report starts the work again until the next one. */
function isRunning(records: readonly DecisionRecord[]): boolean {
  const last = records.findLast(({ kind }) => WORK_KINDS.has(kind) || kind === 'done')
  return !isStopped(records) && last?.kind !== 'done'
}

/** Oldest handover first, a task handed over again by its last one; the rest stay in plan order before them. */
function inHandoverOrder(
  tasks: readonly PlanTask[],
  records: readonly DecisionRecord[]
): PlanTask[] {
  const handedOver = new Map<string, number>()
  for (const [at, record] of records.entries()) {
    if (record.kind === 'started' || record.kind === 'follow_up') {
      handedOver.set(record.task, at)
    }
  }
  const placeOf = ({ id }: PlanTask): number => handedOver.get(id) ?? -1
  return tasks.toSorted((a, b) => placeOf(a) - placeOf(b))
}

type Records = { decisions: DecisionRecord[]; answers: AnswerRecord[]; asks: AskRecord[] }

function orchestraView(
  db: OrchestrationDb,
  orchestra: OrchestraRecord,
  { decisions, answers, asks }: Records
): Pick<OrchestraChat, 'running' | 'tasks' | 'asks' | 'reports'> {
  const records = decisions.filter((record) => record.orchestra === orchestra.id)
  const open = isStopped(records)
    ? []
    : openAsks(asks.filter((ask) => ask.orchestra === orchestra.id)).filter((ask) =>
        stillAsks(db, ask)
      )
  const dropped = new Set(records.flatMap((r) => (r.kind === 'dropped' ? r.task : [])))
  const added = records.flatMap((record) => (record.kind === 'tasks_added' ? record.tasks : []))
  return {
    running: isRunning(records),
    tasks: inHandoverOrder([...orchestra.plan.tasks, ...added], records)
      .filter(({ id }) => !dropped.has(id))
      .map(({ id, title }) => ({
        id: `${orchestra.id}/${id}`,
        name: title,
        state: taskState(
          db,
          records.filter(
            (record) =>
              ('task' in record && record.task === id) ||
              record.kind === 'stopped' ||
              record.kind === 'resumed'
          ),
          open.some(({ task }) => task === id)
        )
      })),
    asks: open.map(askCard),
    reports: reportsOf(
      orchestra,
      records,
      answers.filter((record) => record.orchestra === orchestra.id)
    )
  }
}

/** The chat that conducts a run now; a handover moves the run to another chat. */
export function conductorSession(db: OrchestrationDb, run: string): string | null {
  const row = db.runs.getRun(run)
  return row ? currentRunCoordinatorOrcaSessionId(row) : null
}

/** Orchestras in the order they were planned, grouped by the chat that conducts them. */
export async function orchestrasByChat(
  runtime: Pick<OrcaRuntimeService, 'parts'>
): Promise<Map<string, OrchestraRecord[]>> {
  const orchestras = await readOrchestras()
  const chats = new Map<string, OrchestraRecord[]>()
  if (orchestras.length === 0) {
    return chats
  }
  const db = runtime.parts.orchestration.getOrchestrationDb()
  for (const orchestra of orchestras) {
    const session = conductorSession(db, orchestra.run)
    if (session) {
      const chat = workerDockSourceOfSession(session)
      chats.set(chat, [...(chats.get(chat) ?? []), orchestra])
    }
  }
  return chats
}

export async function readOrchestraChats(
  runtime: Pick<OrcaRuntimeService, 'parts'>
): Promise<OrchestraChat[]> {
  const chats = await orchestrasByChat(runtime)
  if (chats.size === 0) {
    return []
  }
  const [decisions, answers, asks] = await Promise.all([readDecisions(), readAnswers(), readAsks()])
  const db = runtime.parts.orchestration.getOrchestrationDb()
  return [...chats].map(([chat, orchestras]) => {
    const views = orchestras.map((orchestra) =>
      orchestraView(db, orchestra, { decisions, answers, asks })
    )
    return {
      sessions: workerDockSourceSessions(chat),
      workspace: orchestras[0]!.workspace,
      running: views.some(
        ({ running, tasks }, index) =>
          running &&
          // A plan the conductor replaced never gets a report.
          (index === views.length - 1 ||
            tasks.some(({ state }) => state === 'working' || state === 'asks'))
      ),
      tasks: views.flatMap(({ tasks }) => tasks),
      asks: views.flatMap((view) => view.asks),
      reports: views.flatMap(({ reports }) => reports)
    }
  })
}
