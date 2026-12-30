import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { NotNowError, RefusedError, WorkFailedError } from '../errors.ts'
import type { Fields } from '../input/read-input.ts'
import {
  appendDecision,
  isStopped,
  ofKind,
  readDecisions,
  workspacePath
} from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'
import { readReviews, reviewsOf } from '../records/reviews.ts'
import { git, headCommit, isClean } from '../run/git.ts'
import { isRecord, orca } from '../run/orca-command.ts'
import { CONDUCTOR, MAIN_UNIT, requireFinished, unitWorkspace } from './final-review.ts'

const run = promisify(execFile)

async function gh(cwd: string, ...args: string[]): Promise<string> {
  try {
    const { stdout } = await run('gh', args, { cwd, windowsHide: true })
    return stdout.trim()
  } catch (error) {
    const text = isRecord(error) && typeof error.stderr === 'string' ? error.stderr.trim() : ''
    throw new WorkFailedError(`gh ${args[0]} ${args[1]}: ${text || 'failed'}`)
  }
}

function repoOf(url: string): string | null {
  return /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(url)?.[1]?.toLowerCase() ?? null
}

/** My own repository, by name: gh on its own may pick the one it was forked from. */
async function ownRepo(workspace: string): Promise<string> {
  const push = repoOf(await git(workspace, 'remote', 'get-url', '--push', 'origin'))
  const upstream = await git(workspace, 'remote', 'get-url', 'upstream').then(repoOf, () => null)
  if (!push) {
    throw new RefusedError('origin is not a GitHub repository')
  }
  if (push === upstream) {
    throw new RefusedError(`${push} is the original repository`)
  }
  const [owner = ''] = push.split('/')
  const me = (await gh(workspace, 'api', 'user', '--jq', '.login')).toLowerCase()
  if (owner !== me) {
    throw new RefusedError(`${push} does not belong to ${me}`)
  }
  return push
}

async function baseOf(workspace: string, repo: string): Promise<string> {
  const { worktree } = await orca(['worktree', 'show', '--worktree', `path:${workspace}`])
  const from = isRecord(worktree) && typeof worktree.baseRef === 'string' ? worktree.baseRef : ''
  const name = from.replace(/^(?:refs\/heads\/|(?:refs\/remotes\/)?origin\/)/, '')
  if (name && (await git(workspace, 'ls-remote', '--heads', 'origin', `refs/heads/${name}`))) {
    return name
  }
  const view = ['--json', 'defaultBranchRef', '--jq', '.defaultBranchRef.name']
  return gh(workspace, 'repo', 'view', repo, ...view)
}

function requireApproved(orchestra: Orchestra, unit: string, commit: string): void {
  requireFinished(orchestra, unit)
  const records = readDecisions(orchestra.id)
  if (isStopped(records)) {
    throw new NotNowError(`${orchestra.id} is stopped`)
  }
  const reviews = readReviews(orchestra.id)
  const checked =
    unit === MAIN_UNIT
      ? ofKind(records, 'merged').some((merged) => merged.ok && merged.commit === commit)
      : reviewsOf(reviews, 'review').some(
          (review) => review.task === unit && review.verdict === 'pass' && review.commit === commit
        )
  if (!checked) {
    throw new RefusedError('this commit has no passing checks on record')
  }
  const finals = reviewsOf(reviews, 'final').filter(
    (final) => final.unit === unit && final.commit === commit
  )
  const verdictBy = new Map(finals.map(({ by, verdict }) => [by, verdict]))
  const others = [...verdictBy].filter(([by]) => by !== CONDUCTOR)
  if (verdictBy.get(CONDUCTOR) !== 'pass' || others.length === 0) {
    throw new RefusedError('the final review needs two passes on this commit: yours and another')
  }
  if (others.some(([, verdict]) => verdict !== 'pass')) {
    throw new RefusedError('a final review of this commit did not pass')
  }
}

/** Never forced: a workspace with something left in it stays and is reported. */
async function removeChildren(
  orchestra: Orchestra
): Promise<{ removed: string[]; kept: string[] }> {
  const records = readDecisions(orchestra.id)
  const removed: string[] = []
  const kept: string[] = []
  for (const { task, where } of ofKind(records, 'assign')) {
    const path = workspacePath(records, task)
    if (where !== 'new-child' || !path || removed.includes(path) || kept.includes(path)) {
      continue
    }
    await orca(['worktree', 'rm', '--worktree', `path:${path}`]).then(
      () => removed.push(path),
      () => kept.push(path)
    )
  }
  return { removed, kept }
}

export async function openPullRequest(
  orchestra: Orchestra,
  unit: string,
  input: Fields
): Promise<unknown> {
  const title = input.text('title')
  const body = input.text('body')
  const workspace = unitWorkspace(orchestra, unit)
  const commit = await headCommit(workspace)
  requireApproved(orchestra, unit, commit)
  if (!(await isClean(workspace))) {
    throw new NotNowError('commit first: only committed work is pushed')
  }
  const branch = await git(workspace, 'branch', '--show-current')
  const repo = await ownRepo(workspace)
  const base = await baseOf(workspace, repo)
  if (!branch || branch === base || branch === 'main') {
    throw new RefusedError(`work is not pushed straight to ${branch || 'a detached commit'}`)
  }
  await git(workspace, 'push', 'origin', `HEAD:refs/heads/${branch}`)
  const open = await gh(
    workspace,
    'pr',
    'list',
    '--repo',
    repo,
    '--head',
    branch,
    '--state',
    'open',
    '--json',
    'url',
    '--jq',
    '.[0].url // ""'
  )
  const created =
    open ||
    (await gh(
      workspace,
      'pr',
      'create',
      '--repo',
      repo,
      '--base',
      base,
      '--head',
      branch,
      '--title',
      title,
      '--body',
      body
    ))
  const url = created.split('\n').at(-1) ?? created
  const record = appendDecision({ kind: 'pr', orchestra: orchestra.id, unit, url, repo, commit })
  const children = unit === MAIN_UNIT ? await removeChildren(orchestra) : null
  return { ...record, reused: open !== '', children }
}
