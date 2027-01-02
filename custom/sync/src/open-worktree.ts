import { existsSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { git, gitError, tryGit } from './git.ts'

async function gitPath(cwd: string, ...args: string[]): Promise<string> {
  return resolve(cwd, await git(cwd, 'rev-parse', ...args))
}

/** Kept in the worktree's own git folder, so it goes away with the worktree. */
function markerOf(worktree: string): Promise<string> {
  return gitPath(worktree, '--git-path', 'sync-upstream-worktree')
}

/** Files there would show up in somebody's checkout. Asked of the parent, as the place itself may be a worktree. */
async function refuseInsideCheckout(path: string): Promise<void> {
  let parent = dirname(existsSync(path) ? realpathSync(path) : path)
  while (!existsSync(parent)) {
    parent = dirname(parent)
  }
  const { stdout } = await tryGit(parent, 'rev-parse', '--is-inside-work-tree')
  if (stdout.trim() === 'true') {
    throw new Error(`${path} is inside another git checkout; --worktree needs a folder of its own`)
  }
}

async function refuseSparse(worktree: string): Promise<void> {
  const args = ['config', '--type=bool', '--get', 'core.sparseCheckout']
  const result = await tryGit(worktree, ...args)
  if (result.code > 1) {
    throw gitError(args, result)
  }
  if (result.stdout.trim() === 'true') {
    throw new Error(`${worktree} is a sparse checkout, so the checks would miss files`)
  }
}

async function refuseForeign(repo: string, path: string): Promise<void> {
  const top = await gitPath(path, '--show-toplevel')
  const common = realpathSync(await gitPath(path, '--git-common-dir'))
  const ours = common === realpathSync(await gitPath(repo, '--git-common-dir'))
  if (realpathSync(top) !== realpathSync(path) || !ours || !existsSync(await markerOf(path))) {
    throw new Error(`${path} was not made by sync-upstream for ${repo}`)
  }
}

/** Makes the worktree, or reopens one this command made; any other folder is refused. */
export async function openWorktree(repo: string, path: string, start: string): Promise<void> {
  await refuseInsideCheckout(path)
  if (!existsSync(path) || readdirSync(path).length === 0) {
    await git(repo, 'worktree', 'add', '--detach', path, start)
    writeFileSync(await markerOf(path), '')
  } else {
    await refuseForeign(repo, path)
  }
  await refuseSparse(path)
}
