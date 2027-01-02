import { BadInputError } from '../errors.ts'
import type { Plan, PlanTask } from '../plan/plan.ts'
import { ofKind, readDecisions } from './decisions.ts'
import { newId, readWhole, writeWhole } from './record-files.ts'

export type Orchestra = {
  v: 1
  id: string
  at: string
  run: string
  workspace: string
  plan: Plan
  /** The person's request this plan came from. */
  request?: string
}

type SavedRequest = {
  id: string
  at: string
  workspace: string
  text: string
  /** The model `open` gave the chat; a chat keeps it for life. */
  model?: string
}

export function saveRequest(workspace: string, text: string, model: string): string {
  const id = newId('r')
  const saved: SavedRequest = { id, at: new Date().toISOString(), workspace, text, model }
  writeWhole(`requests/${id}.json`, saved, false)
  return id
}

function readRequest(id: string): SavedRequest | null {
  return /^r-[a-z0-9]+$/.test(id) ? readWhole<SavedRequest>(`requests/${id}.json`) : null
}

/** The request an orchestra came from and the model its chat was opened on; null when none was kept. */
export function requestOf(orchestra: Orchestra): { text: string; model: string | null } | null {
  const saved = orchestra.request ? readRequest(orchestra.request) : null
  // Requests saved before models were kept have none, like a chat a person opened.
  return saved && { text: saved.text, model: saved.model || null }
}

export function requestText(id: string | undefined): string {
  if (id === undefined) {
    return ''
  }
  const saved = readRequest(id)
  if (!saved) {
    throw new BadInputError(`no request ${id}`)
  }
  return saved.text
}

function fileOf(id: string): string {
  return `orchestras/${id}.json`
}

export function saveOrchestra(orchestra: Orchestra): void {
  writeWhole(fileOf(orchestra.id), orchestra, false)
}

export function findOrchestra(id: string | undefined): Orchestra {
  // The id becomes a file name, so it is checked before it touches the disk.
  const saved = /^o-[a-z0-9]+$/.test(id ?? '') ? readWhole<Orchestra>(fileOf(id ?? '')) : null
  if (!saved) {
    throw new BadInputError(`no orchestra ${id ?? ''}`)
  }
  const records = readDecisions(saved.id)
  const added = ofKind(records, 'tasks_added').flatMap(({ tasks }) => tasks)
  const dropped = new Set(ofKind(records, 'dropped').map(({ task }) => task))
  const tasks = [...saved.plan.tasks, ...added]
    .filter(({ id: task }) => !dropped.has(task))
    .map((task) => ({ ...task, after: task.after.filter((id) => !dropped.has(id)) }))
  return { ...saved, plan: { ...saved.plan, tasks } }
}

export function findTask(reference: string | undefined): { orchestra: Orchestra; task: PlanTask } {
  const [id, taskId] = (reference ?? '').split('/')
  const orchestra = findOrchestra(id)
  const task = orchestra.plan.tasks.find((candidate) => candidate.id === taskId)
  if (!task) {
    throw new BadInputError(`no task ${taskId ?? ''} in ${orchestra.id}`)
  }
  return { orchestra, task }
}
