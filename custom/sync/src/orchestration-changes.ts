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

/** Upstream commits touching orchestration that at least one of `known` lacks. */
export async function findOrchestrationChanges(
  repo: string,
  upstream: string,
  known: readonly string[]
): Promise<NonNullable<SyncProgress['orchestration']>> {
  const found = new Map<string, string>()
  for (const commit of known) {
    const log = await git(
      repo,
      'log',
      '--full-history',
      '--no-merges',
      '--no-color',
      '--no-show-signature',
      '--format=%H %s',
      upstream,
      `^${commit}`,
      '--',
      ...ORCHESTRATION_PATHS
    )
    for (const line of log.split('\n').filter(Boolean)) {
      const space = line.indexOf(' ')
      found.set(line.slice(0, space), line.slice(space + 1))
    }
  }
  const commits = [...found].map(([hash, subject]) => ({ hash, subject }))
  return { changed: commits.length > 0, commits }
}
