import { homedir } from 'node:os'
import { join } from 'node:path'

export function syncHome(): string {
  const home = process.env.ORCA_CUSTOM_HOME || join(homedir(), '.local', 'share', 'orca-custom')
  return join(home, 'sync')
}
