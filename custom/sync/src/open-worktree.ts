import { existsSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { git } from './git.ts'

async function gitPath(cwd: string, ...args: string[]): Promise<string> {
  return resolve(cwd, await git(cwd, 'rev-parse', ...args))
}

/** Kept in the worktree's own git folder, so it goes away with the worktree. */
function markerOf(worktree: string): Promise<string> {
  return gitPath(worktree, '--git-path', 'sync-upstream-worktree')
}

function realPlace(path: string): string {
  if (existsSync(path) || dirname(path) === path) {
    return realpathSync(path)
  }
  return join(realPlace(dirname(path)), basename(path))
}

function isInside(folder: string, path: string): boolean {
  const steps = relative(folder, path)
  return steps !== '' && steps !== '..' && !steps.startsWith(`..${sep}`) && !isAbsolute(steps)
}

async function refuseInsideCheckout(repo: string, path: string): Promise<void> {
  const listed = await git(repo, 'worktree', 'list', '--porcelain', '-z')
  const checkouts = listed
    .split('\0')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => realPlace(line.slice('worktree '.length)))
  const outer = checkouts.find((folder) => isInside(folder, realPlace(path)))
  if (outer) {
    throw new Error(`${path} is inside ${outer}; --worktree needs a folder of its own`)
  }
}

/** Makes the worktree, or reopens one this command made; any other folder is refused. */
export async function openWorktree(repo: string, path: string, start: string): Promise<void> {
  if (!existsSync(path) || readdirSync(path).length === 0) {
    await refuseInsideCheckout(repo, path)
    await git(repo, 'worktree', 'add', '--detach', path, start)
    writeFileSync(await markerOf(path), '')
    return
  }
  const top = await gitPath(path, '--show-toplevel')
  const common = realpathSync(await gitPath(path, '--git-common-dir'))
  const ours = common === realpathSync(await gitPath(repo, '--git-common-dir'))
  if (realpathSync(top) !== realpathSync(path) || !ours || !existsSync(await markerOf(path))) {
    throw new Error(`${path} was not made by sync-upstream for ${repo}`)
  }
}
