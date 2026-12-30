import { join } from 'node:path'
import { runProcess } from '@orca/process-host'
import { requireCustomRoot } from './custom-root'
import { customHome } from './orchestra/orchestra-records'

export const SETTINGS_FILE = 'settings.json'
const TIMEOUT_MS = 70_000
const CHANGED_MEANWHILE = 9
// The Omapi commands write other parts of this file, so its lock and replacement are theirs.
const WRITE = `
import json, sys
sys.path.insert(0, sys.argv[1])
from omapi.store import update_json
change = json.load(sys.stdin)
def apply(old):
    if any(old.get(part) != value for part, value in change["before"].items()):
        sys.exit(${CHANGED_MEANWHILE})
    return {**old, **change["after"]}
update_json("${SETTINGS_FILE}", {}, apply)
`

/** False when a part in `before` is no longer what the caller read. */
export async function updateSettingsFile(change: {
  before: Record<string, unknown>
  after: Record<string, unknown>
}): Promise<boolean> {
  const { code, stderr } = await runProcess({
    program: 'python3',
    args: ['-I', '-c', WRITE, join(await requireCustomRoot(), 'omapi')],
    env: { ...process.env, ORCA_CUSTOM_HOME: customHome() },
    input: JSON.stringify(change),
    timeoutMs: TIMEOUT_MS
  })
  if (code !== 0 && code !== CHANGED_MEANWHILE) {
    throw new Error(`custom_settings_write_failed: ${stderr.trim().split('\n').at(-1) ?? ''}`)
  }
  return code === 0
}
