import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { WorkFailedError } from '../errors.ts'

const run = promisify(execFile)

/** Untrimmed: a file name can begin or end with white space. */
export async function rawGit(cwd: string, ...args: string[]): Promise<string> {
  try {
    const { stdout } = await run('git', ['-C', cwd, ...args], {
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true
    })
    return stdout
  } catch (error) {
    const text = typeof error === 'object' && error && 'stderr' in error ? String(error.stderr) : ''
    throw new WorkFailedError(`git ${args[0]}: ${text.trim() || 'failed'}`)
  }
}

export async function git(cwd: string, ...args: string[]): Promise<string> {
  return (await rawGit(cwd, ...args)).trim()
}

export async function gitSucceeds(cwd: string, ...args: string[]): Promise<boolean> {
  return git(cwd, ...args).then(
    () => true,
    () => false
  )
}

export async function isClean(cwd: string): Promise<boolean> {
  // Named outright: a person's git settings can leave new files out of the status.
  return (await git(cwd, 'status', '--porcelain', '--untracked-files=normal')) === ''
}

export async function headCommit(cwd: string): Promise<string> {
  return git(cwd, 'rev-parse', 'HEAD')
}
