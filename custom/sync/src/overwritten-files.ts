import { lstatSync } from 'node:fs'
import { join } from 'node:path'
import { git, gitError, tryGit } from './git.ts'

/** The first thing on disk that writing `file` would replace. */
function inTheWay(worktree: string, file: string): string | null {
  const parts = file.split('/')
  for (let length = 1; length <= parts.length; length++) {
    const place = parts.slice(0, length).join('/')
    const stat = lstatSync(join(worktree, place), { throwIfNoEntry: false })
    if (!stat) {
      return null
    }
    if (length === parts.length || !stat.isDirectory()) {
      return place
    }
  }
  return null
}

/** Files that merging `commit` creates. */
export async function findAdded(worktree: string, commit: string): Promise<string[]> {
  const args = ['merge-tree', '--write-tree', '--no-messages', 'HEAD', commit]
  const merged = await tryGit(worktree, ...args)
  if (merged.code > 1) {
    throw gitError(args, merged)
  }
  const [tree = ''] = merged.stdout.split('\n')
  const added = await git(
    worktree,
    'diff-tree',
    '-r',
    '--name-only',
    '--diff-filter=A',
    '--no-renames',
    '-z',
    'HEAD',
    tree
  )
  return added.split('\0').filter(Boolean)
}

/** Untracked files, ignored ones included, that creating `added` would silently replace. */
export async function findOverwritten(
  worktree: string,
  added: readonly string[]
): Promise<string[]> {
  const places = added.flatMap((file) => inTheWay(worktree, file) ?? [])
  if (places.length === 0) {
    return []
  }
  const untracked = await git(
    worktree,
    '--literal-pathspecs',
    'ls-files',
    '--others',
    '--directory',
    '--no-empty-directory',
    '-z',
    '--',
    ...new Set(places)
  )
  return untracked.split('\0').filter(Boolean)
}
