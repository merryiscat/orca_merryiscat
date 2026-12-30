import { BadInputError } from '../errors.ts'
import type { Plan, PlanTask } from '../plan/plan.ts'
import { ofKind, readDecisions } from './decisions.ts'
import { readWhole, writeWhole } from './record-files.ts'

export type Orchestra = {
  v: 1
  id: string
  at: string
  run: string
  workspace: string
  plan: Plan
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
  const added = ofKind(readDecisions(saved.id), 'tasks_added').flatMap(({ tasks }) => tasks)
  return { ...saved, plan: { ...saved.plan, tasks: [...saved.plan.tasks, ...added] } }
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
