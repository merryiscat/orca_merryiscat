import { useMemo } from 'react'
import type { Bot } from '../../../../shared/bot-types'
import { structuredAgentSessionTabId } from '../../../../shared/agent-session/view/structured-agent-session-projection'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { openBotChat, useHostBots } from '@/lib/bot-catalog'
import { requestNativeChatComposerFocus } from '@/lib/text-input/focus/native-chat-composer-focus-intent'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { structuredAgentSessionDraftScopeKey } from '@/store/native-chat/drafts/native-chat-draft-scope'
import { appendNativeChatDraftCache } from '@/store/native-chat/drafts/native-chat-draft-views'
import { useAppStoreKey } from '@/store/use-app-store-keys'

export type OmapiProject = { path: string; name: string }

/** The names the bots are made with; a person may rename any bot that has a project. */
export const PM_BOT = 'PM 봇'
export const DRAWING_BOT = '설계 도우미'
export const projectBotName = (project: OmapiProject): string => `${project.name} 담당`

export type OmapiBots = {
  named: (name: string) => Bot | null
  ofProject: (project: OmapiProject) => Bot | null
  projectIdOf: (project: OmapiProject) => string | undefined
  repoIdOf: (project: OmapiProject) => string | undefined
}

export function useOmapiBots(target: RuntimeClientTarget): OmapiBots {
  const hostId = getRuntimeTargetHostId(target)
  const bots = useHostBots(hostId)
  const repos = useAppStoreKey('repos')
  const projects = useAppStoreKey('projects')
  const projectHostSetups = useAppStoreKey('projectHostSetups')
  return useMemo(() => {
    const named = (name: string): Bot | null => bots.find((bot) => bot.name === name) ?? null
    const repoIdOf = ({ path }: OmapiProject): string | undefined =>
      repos.find((repo) => repo.path === path && getRepoExecutionHostId(repo) === hostId)?.id
    const projectIdOf = (project: OmapiProject): string | undefined => {
      const repoId = repoIdOf(project)
      return (
        projectHostSetups.find((setup) => setup.repoId === repoId)?.projectId ??
        projects.find((entry) => repoId !== undefined && entry.sourceRepoIds.includes(repoId))?.id
      )
    }
    const ofProject = (project: OmapiProject): Bot | null => {
      const owned = named(projectBotName(project))
      const projectId = projectIdOf(project)
      return (
        owned ?? (projectId ? bots.find((bot) => bot.projectId === projectId) : undefined) ?? null
      )
    }
    return { named, ofProject, projectIdOf, repoIdOf }
  }, [bots, hostId, repos, projects, projectHostSetups])
}

/** Leaves the words in the bot's box, unsent, for the person to finish. */
export async function writeInBotBox(bot: Bot, text: string): Promise<void> {
  const sessionId = await openBotChat(bot)
  appendNativeChatDraftCache(structuredAgentSessionDraftScopeKey(sessionId), text)
  requestNativeChatComposerFocus(structuredAgentSessionTabId(sessionId), { revealDraft: true })
}
