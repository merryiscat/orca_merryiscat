import { execFile } from 'node:child_process'

type GitResult = { code: number; stdout: string; stderr: string }

// A caller's GIT_DIR and the like would override -C and point git at another checkout.
const REPO_ENV = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_NAMESPACE']

export const childEnv = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !REPO_ENV.includes(name))),
  GIT_TERMINAL_PROMPT: '0'
}

function withoutCredentials(text: string): string {
  return text.replaceAll(/:\/\/[^/\s@]+@/g, '://')
}

export function tryGit(cwd: string, ...args: string[]): Promise<GitResult> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      ['-C', cwd, ...args],
      { env: childEnv, maxBuffer: 64 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (error && typeof error.code !== 'number') {
          reject(new Error(`git could not run: ${withoutCredentials(error.message)}`))
          return
        }
        resolve({ code: Number(error?.code ?? 0), stdout, stderr: withoutCredentials(stderr) })
      }
    )
  })
}

export function gitError(args: readonly string[], { code, stdout, stderr }: GitResult): Error {
  const said = stderr.trim() || stdout.trim() || `exit ${code}`
  return new Error(`git ${args.join(' ')}: ${said}`)
}

export async function git(cwd: string, ...args: string[]): Promise<string> {
  const result = await tryGit(cwd, ...args)
  if (result.code !== 0) {
    throw gitError(args, result)
  }
  return result.stdout.trimEnd()
}

export async function findCommit(cwd: string, ref: string): Promise<string | null> {
  const { code, stdout } = await tryGit(cwd, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`)
  return code === 0 ? stdout.trim() : null
}

export async function commitOf(cwd: string, ref: string): Promise<string> {
  return git(cwd, 'rev-parse', '--verify', `${ref}^{commit}`)
}

export async function isAncestor(cwd: string, older: string, newer: string): Promise<boolean> {
  const args = ['merge-base', '--is-ancestor', older, newer]
  const result = await tryGit(cwd, ...args)
  if (result.code > 1) {
    throw gitError(args, result)
  }
  return result.code === 0
}
