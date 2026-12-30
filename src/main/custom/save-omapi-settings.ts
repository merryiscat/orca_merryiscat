import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isPlainRecord } from '../../shared/validation/plain-record'

type SettingsChange = {
  project?: { path: string; name: string; managed: boolean }
  reserve?: { session: number; weekly: number }
}

function customHome(): string {
  return process.env.ORCA_CUSTOM_HOME || join(homedir(), '.local', 'share', 'orca-custom')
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

function withChange(settings: Record<string, unknown>, change: SettingsChange): object {
  const { project, reserve } = change
  const listed: unknown[] = Array.isArray(settings.projects) ? settings.projects : []
  return {
    ...settings,
    ...(reserve ? { reserve } : {}),
    ...(project
      ? {
          projects: [
            ...listed.filter((entry) => !isPlainRecord(entry) || entry.path !== project.path),
            project
          ]
        }
      : {})
  }
}

async function save(change: SettingsChange): Promise<void> {
  if (change.project?.managed) {
    await startRecords(change.project.path)
  }
  const home = customHome()
  const file = join(home, 'settings.json')
  await mkdir(home, { recursive: true, mode: 0o700 })
  const next = withChange(await readSettings(file), change)
  const temporary = join(home, `.settings.${randomUUID()}.tmp`)
  try {
    await writeFile(temporary, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
    await rename(temporary, file)
  } finally {
    await rm(temporary, { force: true })
  }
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

let queue: Promise<void> = Promise.resolve()

/** Whether a project is managed is the person's choice, so no agent command changes it. */
export function saveOmapiSettings(change: SettingsChange): Promise<void> {
  const saved = queue.then(() => save(change))
  queue = saved.catch(() => undefined)
  return saved
}
