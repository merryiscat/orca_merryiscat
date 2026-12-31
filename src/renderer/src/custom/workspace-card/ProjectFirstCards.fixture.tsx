import { defineFixture } from '../../component-fixtures/component-fixture'
import WorktreeCard from '@/components/sidebar/workspace-card/surface/WorktreeCard'
import {
  makeWorktree,
  seedWorkspaces,
  type WorkspaceSeed
} from '@/components/sidebar/worktree-card-slot-fixture-seeds'
import { useAppStore } from '@/store'
import type { Repo } from '#shared/repository/repo-types'

const NOW = 1_796_900_000_000

type CardSeed = {
  project: string
  color: string
  name: string
  agents?: WorkspaceSeed['agents']
  unread?: boolean
  active?: boolean
  pr?: number
}

const AWAKE: WorkspaceSeed['agents'] = [{ agentType: 'claude', state: 'done', minutesAgo: 4 }]

const CARDS: CardSeed[] = [
  { project: 'billing-service', color: '#3b82f6', name: 'main', agents: AWAKE, pr: 482 },
  { project: 'marketing-site', color: '#ef4444', name: 'main', pr: 97 },
  { project: 'mobile-app', color: '#22c55e', name: 'speed-up-search', active: true },
  { project: 'data-pipeline', color: '#a855f7', name: 'add-export-button', unread: true },
  {
    project: 'docs-portal',
    color: '#f97316',
    name: 'fix-login-redirect',
    agents: [{ agentType: 'codex', state: 'done', minutesAgo: 6, unread: true }]
  },
  {
    project: 'enterprise-billing-reconciliation-service',
    color: '#14b8a6',
    name: 'migrate-legacy-webhooks-to-the-new-queue'
  }
]

function cards({
  width,
  v2,
  branch,
  projectMark = true
}: {
  width: number
  v2: boolean
  branch: boolean
  projectMark?: boolean
}) {
  const rows = CARDS.map((card, index) => {
    const repo: Repo = {
      id: `repo-${index}`,
      path: `/p/${card.project}`,
      displayName: card.project,
      badgeColor: card.color,
      addedAt: index
    }
    const seed: WorkspaceSeed = {
      id: `${repo.id}-wt`,
      name: card.name,
      agents: card.agents ?? [],
      manualUnread: card.unread,
      lastActivityMinutesAgo: 4
    }
    const linkedItems = card.pr
      ? [
          {
            provider: 'github' as const,
            type: 'pr' as const,
            number: card.pr,
            url: `https://example.com/p/${card.pr}`
          }
        ]
      : []
    return {
      card,
      repo,
      seed,
      worktree: {
        ...makeWorktree(seed, NOW),
        repoId: repo.id,
        isMainWorktree: card.name === 'main',
        linkedItems
      }
    }
  })
  return defineFixture({
    // ComponentFixtureFrame adds p-4 (32px) around the rendered sidebar slice.
    width: width + 32,
    setup: () => {
      seedWorkspaces(
        rows.map(({ seed }) => seed),
        NOW
      )
      useAppStore.setState((state) => ({
        repos: rows.map(({ repo }) => repo),
        groupBy: 'none',
        worktreesByRepo: Object.fromEntries(
          rows.map(({ repo, worktree }) => [repo.id, [worktree]])
        ),
        worktreeCardProperties: branch
          ? ['status', 'inline-agents', 'branch', 'pr']
          : ['status', 'inline-agents', 'pr'],
        agentActivityDisplayMode: 'compact',
        settings: state.settings
          ? {
              ...state.settings,
              experimentalNewWorktreeCardStyle: true,
              experimentalWorktreeCardV2: v2,
              worktreeCardProjectBadge: projectMark,
              worktreeCardProjectName: true
            }
          : null
      }))
    },
    render: () => (
      <div className="space-y-0.5 bg-worktree-sidebar px-1 py-1.5" style={{ width }}>
        {rows.map(({ card, repo, worktree }) => (
          <WorktreeCard
            key={worktree.id}
            worktree={worktree}
            repo={repo}
            isActive={card.active === true}
            flushSurface
            nativeDragEnabled={false}
            showProjectNameBadge
          />
        ))}
      </div>
    )
  })
}

/** Top to bottom: awake, asleep, asleep and selected, asleep and unread, awake and unread, long names. */
export const states = cards({ width: 280, v2: true, branch: false })
export const withBranch = cards({ width: 280, v2: true, branch: true })
/** With the project mark off, the name itself opens the project's popover. */
export const markOff = cards({ width: 280, v2: true, branch: false, projectMark: false })
export const prFocused = cards({ width: 280, v2: false, branch: false })
