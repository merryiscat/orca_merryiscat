import { existsSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { git, gitError, tryGit } from './git.ts'

function trimmed(place: string): string {
  return place.replace(/(?:\/|\\|\.git)+$/i, '')
}

/** One name for every spelling of the same repository. */
function repositoryName(repo: string, url: string): string {
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(url) && !/^file:/i.test(url)) {
    const { hostname, pathname } = new URL(url)
    return trimmed(`${hostname}${pathname}`).toLowerCase()
  }
  // host:path is ssh; one letter before the colon is a Windows drive.
  const ssh = /^(?:[^/@]+@)?([^/:]{2,}):\/*(.*)$/.exec(url)
  if (ssh && !/^file:/i.test(url)) {
    return trimmed(`${ssh[1]}/${ssh[2]}`).toLowerCase()
  }
  const path = resolve(repo, /^file:/i.test(url) ? fileURLToPath(url) : url)
  const found = [path, `${path}.git`].find((candidate) => existsSync(candidate))
  return trimmed(found ? realpathSync.native(found) : path)
}

async function remoteNames(repo: string, ...args: string[]): Promise<string[]> {
  const urls = await git(repo, 'remote', 'get-url', ...args)
  return urls.split('\n').map((url) => repositoryName(repo, url))
}

/** A push also moves the local ref its fetch mapping names, even a branch that is checked out. */
async function refuseLocalMapping(repo: string): Promise<void> {
  const args = ['config', '-z', '--get-all', 'remote.origin.fetch']
  const result = await tryGit(repo, ...args)
  if (result.code > 1) {
    throw gitError(args, result)
  }
  const outside = result.stdout.split('\0').find((mapping) => {
    const [, target = ''] = mapping.split(':')
    return target !== '' && !target.startsWith('refs/remotes/')
  })
  if (outside !== undefined) {
    throw new Error(`origin has a fetch mapping outside refs/remotes/: ${outside}`)
  }
}

export async function refuseWrongRemotes(repo: string): Promise<void> {
  const upstream = await remoteNames(repo, '--all', 'upstream')
  const [fork = ''] = await remoteNames(repo, 'origin')
  const pushed = await remoteNames(repo, '--push', '--all', 'origin')
  if ([fork, ...pushed].some((name) => upstream.includes(name))) {
    throw new Error('origin and upstream are the same repository')
  }
  const other = pushed.find((name) => name !== fork)
  if (other !== undefined) {
    throw new Error(`origin fetches from ${fork} but pushes to ${other}`)
  }
  await refuseLocalMapping(repo)
}

/** The only push: always from the repository whose remotes were just compared. */
export async function pushToFork(
  repo: string,
  commit: string,
  branch: 'main' | 'merryiscat'
): Promise<void> {
  await refuseWrongRemotes(repo)
  await git(repo, 'push', '--no-follow-tags', 'origin', `${commit}:refs/heads/${branch}`)
}
