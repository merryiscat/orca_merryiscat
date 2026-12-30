import { git } from './git.ts'
import type { SyncProgress } from './sync-report.ts'

const ORCHESTRATION_PATHS = [
  'src/main/runtime/orchestration',
  'src/main/runtime/rpc/methods/orchestration*',
  'src/main/runtime/rpc/orchestration*',
  'src/cli/orchestration',
  'src/cli/specs/orchestration*',
  'src/cli/discovery/orchestration*',
  'src/cli/skills/guides/orchestration*',
  'src/cli/skills/stubs/orchestration*',
  'src/shared/orchestration*',
  'src/shared/rpc-contract/orchestration*',
  'skills/orchestration',
  'docs/site/content/docs/cli/orchestration.mdx'
]

/** Upstream commits `branch` lacks that touch orchestration. */
export async function findOrchestrationChanges(
  repo: string,
  upstream: string,
  branch: string
): Promise<NonNullable<SyncProgress['orchestration']>> {
  const log = await git(
    repo,
    'log',
    '--full-history',
    '--no-merges',
    '--no-color',
    '--no-show-signature',
    '--format=%H %s',
    upstream,
    `^${branch}`,
    '--',
    ...ORCHESTRATION_PATHS
  )
  const commits = log
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const space = line.indexOf(' ')
      return { hash: line.slice(0, space), subject: line.slice(space + 1) }
    })
  return { changed: commits.length > 0, commits }
}
