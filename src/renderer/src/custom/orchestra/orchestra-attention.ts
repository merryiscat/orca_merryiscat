import {
  notificationExecutionHostForOwner,
  notificationSourceForOwner,
  notificationWorkspaceExecutionHostForOwner
} from '../../../../shared/notifications/notification-source'
import { chatPaneKey } from '../../../../shared/agent-session/view/structured-agent-session-projection'
import type { OrchestraChat } from '../../../../shared/custom/orchestra-chats'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  deliverAgentAttentionNotification,
  readAgentAttentionNotificationSound
} from '@/attention/agent-attention-notification-delivery'
import { getNotificationWorkspaceLabels } from '@/attention/notification-workspace-labels'
import { resolveNotificationTabOwner } from '@/attention/notification-subject-owner'
import { isWorktreeNotificationDeliveryMuted } from '@/attention/worktree-notification-mute'
import { createStructuredAttentionSurface } from '@/components/native-chat/session/attention/structured-attention-surface'
import { readStructuredChatTabName } from '@/runtime/native-chat/naming/structured-chat-tab-name'
import {
  structuredTabsShowingConversation,
  type StructuredTab
} from '@/runtime/native-chat/tab-inventory/structured-agent-session-tabs'
import { useAppStore } from '@/store'
import { findOrchestraChat } from './orchestra-chats-feed'

type News =
  | { id: string; state: 'blocked'; question: string }
  | { id: string; state: 'done'; summary: string }

/** Chats whose report was just announced; the turn that wrote it ends right after. */
const reported = new Set<string>()

function openTab(chat: OrchestraChat): StructuredTab | undefined {
  const { unifiedTabsByWorktree } = useAppStore.getState()
  for (const session of chat.sessions) {
    for (const tab of structuredTabsShowingConversation(
      unifiedTabsByWorktree,
      chatPaneKey(session)
    )) {
      return tab
    }
  }
  return undefined
}

function announce(environmentId: string, chat: OrchestraChat, news: News): void {
  const state = useAppStore.getState()
  const tab = openTab(chat)
  const subject = tab && { workspaceId: tab.worktreeId, surfaceKey: chatPaneKey(tab.entityId) }
  const surface = createStructuredAttentionSurface(state)
  if (subject) {
    if (surface.isSurfaceViewed(subject) || surface.isWorkspaceMuted(subject.workspaceId)) {
      return
    }
    state.markAgentAttentionUnread({
      workspaceId: subject.workspaceId,
      subjectKey: subject.surfaceKey,
      groupId: tab.id,
      reason: 'agent-completion'
    })
    if (isWorktreeNotificationDeliveryMuted(state, subject.workspaceId)) {
      return
    }
  }
  const owner = environmentId
    ? { executionHostId: null, runtimeEnvironmentId: environmentId }
    : tab
      ? resolveNotificationTabOwner(state, tab)
      : null
  const executionHost = notificationExecutionHostForOwner(owner)
  const title = tab ? readStructuredChatTabName(tab, state) : undefined
  const id = `orchestra:${environmentId}:${news.id}`
  deliverAgentAttentionNotification(
    {
      source: 'agent-task-complete',
      surface: 'agent-session',
      notificationId: id,
      attentionKey: id,
      // Phones are left out: the design notifies the computer the person works on.
      mobileDeliveredByHost: true,
      workspaceExecutionHostId: notificationWorkspaceExecutionHostForOwner(owner),
      ...(executionHost ? { executionHost } : {}),
      ...(subject
        ? {
            worktreeId: subject.workspaceId,
            paneKey: subject.surfaceKey,
            isActiveWorktree: surface.isWorkspaceActive(subject.workspaceId),
            ...getNotificationWorkspaceLabels(state, subject.workspaceId, title)
          }
        : {}),
      notificationSourceId: notificationSourceForOwner(owner, state),
      terminalTitle: title,
      agentType: 'claude',
      agentState: news.state,
      ...(news.state === 'blocked'
        ? { agentPendingPrompt: { question: news.question } }
        : { agentTurnOutcome: 'success', agentLastAssistantMessage: news.summary })
    },
    readAgentAttentionNotificationSound(state.settings ?? {})
  )
}

/** Announces each open question once, and each report that was not there when the app connected. */
export function createOrchestraAnnouncer(
  environmentId: string
): (chats: readonly OrchestraChat[]) => void {
  const seen = new Set<string>()
  let connected = false
  return (chats) => {
    for (const chat of chats) {
      for (const { id, question } of chat.asks) {
        if (!seen.has(id)) {
          seen.add(id)
          announce(environmentId, chat, { id, state: 'blocked', question })
        }
      }
      for (const { id, summary } of chat.reports) {
        if (!seen.has(id)) {
          seen.add(id)
          if (connected) {
            chat.sessions.forEach((session) => reported.add(session))
            announce(environmentId, chat, { id, state: 'done', summary })
          }
        }
      }
    }
    connected = true
  }
}

/** A conductor's turn that ended with work still going, or whose end was already announced. */
export function isConductorPause(
  target: RuntimeClientTarget | undefined,
  sessionId: string
): boolean {
  if (reported.delete(sessionId)) {
    return true
  }
  const chat = findOrchestraChat(target ?? { kind: 'local' }, sessionId)
  return (
    chat !== null && (chat.asks.length > 0 || chat.tasks.some(({ state }) => state === 'working'))
  )
}
