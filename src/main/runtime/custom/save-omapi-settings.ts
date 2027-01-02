import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isPlainRecord } from '#shared/validation/plain-record'
import { customHome } from './orchestra/orchestra-records'
import { writeOmapi } from './run-omapi'
import { SETTINGS_FILE, updateSettingsFile } from './update-settings-file'

type SettingsChange = {
  project?: { path: string; name: string; managed: boolean }
  reserve?: { session: number; weekly: number }
  schedule?: Record<string, { day: string; time: string }>
  talkMinutes?: number
  order?: string[]
}

async function readSettings(file: string): Promise<Record<string, unknown>> {
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return {}
    }
    throw error
  }
  const parsed: unknown = JSON.parse(text)
  // Saving over a file that can't be read would lose the person's settings.
  if (!isPlainRecord(parsed)) {
    throw new Error('custom_settings_unreadable')
  }
  return parsed
}

function withProject(listed: unknown, project: NonNullable<SettingsChange['project']>): unknown[] {
  const others: unknown[] = Array.isArray(listed) ? listed : []
  return [
    ...others.filter((entry) => !isPlainRecord(entry) || entry.path !== project.path),
    project
  ]
}

const TRIES = 3

async function saveFile({ project, ...plain }: Omit<SettingsChange, 'order'>): Promise<void> {
  if (project?.managed) {
    await startRecords(project.path)
  }
  const home = customHome()
  await mkdir(home, { recursive: true, mode: 0o700 })
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const { projects = null } = await readSettings(join(home, SETTINGS_FILE))
    const saved = await updateSettingsFile({
      before: project ? { projects } : {},
      after: {
        ...plain,
        ...(project ? { projects: withProject(projects, project) } : {})
      }
    })
    if (saved) {
      return
    }
  }
  throw new Error('custom_settings_busy')
}

const STATE_TEXT = '# 지금 상태\n\n(없음)\n\n# 막힌 것\n\n(없음)\n\n# 다음\n\n(없음)\n'

async function startRecords(project: string): Promise<void> {
  if (!(await stat(project)).isDirectory()) {
    throw new Error('custom_project_missing')
  }
  const records = join(project, 'ohmypm')
  await mkdir(records, { recursive: true })
  try {
    await writeFile(join(records, 'state.md'), STATE_TEXT, { flag: 'wx' })
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
      throw error
    }
  }
}

async function save({ order, ...change }: SettingsChange): Promise<void> {
  if (!order || Object.keys(change).length > 0) {
    await saveFile(change)
  }
  if (order) {
    await writeOmapi(['order', ...order])
  }
}

let queue: Promise<void> = Promise.resolve()

/** Whether a project is managed is the person's choice, so no agent command changes it. */
export function saveOmapiSettings(change: SettingsChange): Promise<void> {
  const saved = queue.then(() => save(change))
  queue = saved.catch(() => undefined)
  return saved
}
