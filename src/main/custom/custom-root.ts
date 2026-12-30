import { access } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const CONDUCTOR_SKILL = join('skills', 'conductor', 'SKILL.md')

export function fileExists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false
  )
}

function holdsCustomFiles(root: string): Promise<boolean> {
  return fileExists(join(root, CONDUCTOR_SKILL))
}

/** Agents read these files, so an installed host names a real folder; a checkout build finds its own. */
export async function findCustomRoot(
  configured = process.env.ORCA_CUSTOM_ROOT,
  start = __dirname
): Promise<string | null> {
  if (configured) {
    return (await holdsCustomFiles(configured)) ? configured : null
  }
  for (let folder = start; ; folder = dirname(folder)) {
    const candidate = join(folder, 'custom')
    if (await holdsCustomFiles(candidate)) {
      return candidate
    }
    if (dirname(folder) === folder) {
      return null
    }
  }
}

export async function requireCustomRoot(): Promise<string> {
  const root = await findCustomRoot()
  if (!root) {
    throw new Error('custom_files_missing')
  }
  return root
}
