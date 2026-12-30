import { commitOf, findCommit, git, isAncestor, tryGit } from './git.ts'
import { HandNeededError, type SyncProgress } from './sync-report.ts'

async function moveLocalMain(
  repo: string,
  upstream: string
): Promise<NonNullable<SyncProgress['main']>['local']> {
  const local = await findCommit(repo, 'refs/heads/main')
  if (!local) {
    return 'missing'
  }
  if (local === upstream) {
    return 'unchanged'
  }
  const worktrees = await git(repo, 'worktree', 'list', '--porcelain')
  if (worktrees.split('\n').includes('branch refs/heads/main')) {
    return 'checked_out'
  }
  // Fetching from itself moves the branch forward only, and refuses one that is in use.
  const { code } = await tryGit(
    repo,
    'fetch',
    '--no-tags',
    '--no-prune',
    '.',
    'refs/remotes/upstream/main:refs/heads/main'
  )
  return code === 0 ? 'moved' : 'unchanged'
}

/** Brings the fork's main up to upstream's and returns that commit. */
export async function updateForkMain(repo: string, progress: SyncProgress): Promise<string> {
  await git(repo, 'fetch', '--no-tags', 'upstream', 'main')
  await git(repo, 'fetch', '--no-tags', 'origin', 'main', 'merryiscat')
  const upstream = await commitOf(repo, 'refs/remotes/upstream/main')
  const before = await commitOf(repo, 'refs/remotes/origin/main')
  const main = { before, after: before, pushed: false, local: null }
  progress.main = main

  const diverged: string[] = []
  for (const ref of ['refs/remotes/origin/main', 'refs/heads/main']) {
    const commit = await findCommit(repo, ref)
    if (commit && !(await isAncestor(repo, commit, upstream))) {
      diverged.push(ref)
    }
  }
  if (diverged.length > 0) {
    throw new HandNeededError(
      'main_diverged',
      `${diverged.join(' and ')} has commits that upstream/main does not`
    )
  }

  if (before !== upstream) {
    await git(repo, 'push', 'origin', `${upstream}:refs/heads/main`)
    progress.main = { ...main, after: upstream, pushed: true }
  }
  progress.main.local = await moveLocalMain(repo, upstream)
  return upstream
}
