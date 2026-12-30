import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { commitOf, findCommit, git, gitError, isAncestor, tryGit } from './git.ts'
import { findAdded, findOverwritten } from './overwritten-files.ts'
import { HandNeededError, type SyncProgress } from './sync-report.ts'

const UNFINISHED = ['rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD', 'REVERT_HEAD']

export async function changedFiles(worktree: string): Promise<string[]> {
  const status = await git(worktree, 'status', '--porcelain', '--no-renames', '-z')
  return status
    .split('\0')
    .filter(Boolean)
    .map((entry) => entry.slice(3))
}

export function describeFiles(files: readonly string[]): string {
  const rest = files.length - 10
  return files.slice(0, 10).join(', ') + (rest > 0 ? ` and ${rest} more` : '')
}

async function conflictedFiles(worktree: string): Promise<string[]> {
  const names = await git(worktree, 'diff', '--name-only', '--diff-filter=U', '-z')
  return names.split('\0').filter(Boolean)
}

function stopAtConflict(progress: SyncProgress, conflicts: string[]): never {
  progress.merge = { result: 'conflict', conflicts }
  throw new HandNeededError('conflict', `merge conflicts in ${describeFiles(conflicts)}`)
}

async function refuseIfBusy(worktree: string, progress: SyncProgress): Promise<void> {
  const conflicts = await conflictedFiles(worktree)
  const merging = (await findCommit(worktree, 'MERGE_HEAD')) !== null
  if (merging && conflicts.length > 0) {
    stopAtConflict(progress, conflicts)
  }
  if (merging) {
    throw new HandNeededError('worktree_busy', 'a resolved merge is not committed yet')
  }
  for (const name of UNFINISHED) {
    if (existsSync(resolve(worktree, await git(worktree, 'rev-parse', '--git-path', name)))) {
      throw new HandNeededError('worktree_busy', `an unfinished git operation (${name})`)
    }
  }
  const { code, stdout } = await tryGit(worktree, 'symbolic-ref', '--quiet', 'HEAD')
  if (code === 0) {
    throw new HandNeededError('worktree_busy', `the worktree is on ${stdout.trim()}, not detached`)
  }
  const changed = await changedFiles(worktree)
  if (changed.length > 0) {
    throw new HandNeededError('worktree_busy', `uncommitted changes in ${describeFiles(changed)}`)
  }
}

async function refuseOverwriting(worktree: string, commit: string): Promise<void> {
  const added = await findAdded(worktree, commit)
  // Names that are not UTF-8 arrive with this mark, and looking those up on disk finds nothing.
  const unreadable = added.filter((file) => file.includes('\uFFFD'))
  if (unreadable.length > 0) {
    throw new HandNeededError(
      'worktree_busy',
      `the merge adds names that cannot be checked: ${describeFiles(unreadable)}`
    )
  }
  const files = await findOverwritten(worktree, added)
  if (files.length > 0) {
    throw new HandNeededError(
      'worktree_busy',
      `the merge would overwrite untracked ${describeFiles(files)}`
    )
  }
}

async function mergeInto(
  worktree: string,
  commit: string,
  name: string,
  progress: SyncProgress
): Promise<void> {
  if (await isAncestor(worktree, commit, 'HEAD')) {
    return
  }
  await refuseOverwriting(worktree, commit)
  // Auto-staged old resolutions would hide the conflict from this report.
  const args = ['-c', 'rerere.autoUpdate=false', 'merge', '--no-ff', '-m', `Merge ${name}`, commit]
  const result = await tryGit(worktree, ...args)
  if (result.code !== 0) {
    const conflicts = await conflictedFiles(worktree)
    if (conflicts.length > 0) {
      stopAtConflict(progress, conflicts)
    }
    throw gitError(args, result)
  }
  progress.merge = { result: 'merged', conflicts: [] }
}

/** Leaves the worktree's HEAD holding its own commits, the fork's branch and upstream. */
export async function mergeUpstream(
  worktree: string,
  branch: string,
  upstream: string,
  progress: SyncProgress
): Promise<string> {
  await refuseIfBusy(worktree, progress)
  if (await isAncestor(worktree, 'HEAD', branch)) {
    await refuseOverwriting(worktree, branch)
    await git(worktree, 'merge', '--ff-only', branch)
  }
  progress.merge = { result: 'nothing_new', conflicts: [] }
  await mergeInto(worktree, branch, "branch 'merryiscat' of origin", progress)
  await mergeInto(worktree, upstream, "branch 'main' into merryiscat", progress)
  return commitOf(worktree, 'HEAD')
}
