import { chatPaneKey } from '#shared/agent-session/view/structured-agent-session-projection'
import type { OrchestraChat } from '#shared/custom/orchestra-chats'
import type { MobileNotificationEvent } from '#shared/notifications/mobile-notification-events'
import { isNotificationSourceEnabled } from '#shared/notifications/notification-source-gate'
import type {
  NotificationDispatchRequest,
  NotificationSettings
} from '#shared/notifications/notification-settings-types'
import { buildNotificationOptions } from '../../../notifications/notification-options'
import { getRuntimeDesktopSurface } from '../../construction/runtime-desktop-surface'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { readAgentSessionRecordStore } from '../../orchestration/addressing/session-lineage/structured-session-lineage'
import { readStructuredAttentionWorkspaceLabels } from '../../agent-session/lifecycle/structured-agent-session-mobile-attention'
import type { StructuredChatHostDeps } from '../../session-tabs/chat/structured-chat-host-contract'
import { findCustomRoot } from '../custom-root'
import { watchOrchestraChats } from './watch-orchestra-chats'

type Runtime = Pick<OrcaRuntimeService, 'parts'>
type News = { id: string; question: string } | { id: string; summary: string }

type OrchestraPhoneAlertDeps = {
  readNotificationSettings: () => NotificationSettings | undefined
  readWorkspaceLabels: (
    workspace: string
  ) => Pick<NotificationDispatchRequest, 'repoLabel' | 'worktreeLabel'>
  workspaceOf: (sessionId: string) => string | undefined
  isWorkspaceMuted: (workspace: string) => boolean
  dispatch: (event: MobileNotificationEvent) => void
}

const noticeId = (id: string): string => `orchestra::${id}`

/** Sends this host's phones each question handed to the person and each final report. */
class OrchestraPhoneAlerts {
  private chats: readonly OrchestraChat[] = []
  private asked = new Set<string>()
  /** Null until the first read, whose questions and reports are old news. */
  private reports: Set<string> | null = null
  /** Chats whose report was just announced; the turn that wrote it ends right after. */
  private readonly reported = new Set<string>()

  constructor(private readonly deps: OrchestraPhoneAlertDeps) {}

  /** A conductor's turn that ended before its report, or whose report was already announced. */
  readonly isPause = (sessionId: string): boolean =>
    this.reported.delete(sessionId) ||
    this.chats.some(({ running, sessions }) => running && sessions.includes(sessionId))

  readonly update = (chats: readonly OrchestraChat[]): void => {
    const first = this.reports === null
    const known = this.reports ?? new Set<string>()
    const open = new Set<string>()
    this.chats = chats
    for (const chat of chats) {
      for (const { id, question } of chat.asks) {
        open.add(id)
        if (!first && !this.asked.has(id)) {
          this.announce(chat, { id, question })
        }
      }
      for (const { id, summary } of chat.reports) {
        if (!first && !known.has(id)) {
          chat.sessions.forEach((session) => this.reported.add(session))
          this.announce(chat, { id, summary })
        }
        known.add(id)
      }
    }
    for (const id of this.asked) {
      if (!open.has(id)) {
        this.deps.dispatch({ type: 'dismiss', notificationId: noticeId(id) })
      }
    }
    this.asked = open
    this.reports = known
  }

  private announce(chat: OrchestraChat, news: News): void {
    const settings = this.deps.readNotificationSettings()
    const session = chat.sessions.at(-1)
    // Records name the folder; the phone opens a workspace by its id.
    const workspace = session && this.deps.workspaceOf(session)
    if (!settings || !workspace || this.deps.isWorkspaceMuted(workspace)) {
      return
    }
    const asks = 'question' in news
    const agentState = asks ? 'blocked' : 'done'
    const request: NotificationDispatchRequest = {
      source: asks ? 'agent-task-complete' : 'orchestra-report',
      surface: 'agent-session',
      worktreeId: workspace,
      ...this.deps.readWorkspaceLabels(workspace),
      agentType: 'claude',
      agentState,
      ...(asks
        ? { agentPendingPrompt: { question: news.question } }
        : { agentTurnOutcome: 'success', agentLastAssistantMessage: news.summary })
    }
    const { title, body } = buildNotificationOptions(
      request,
      getRuntimeDesktopSurface().translateNotification
    )
    const id = noticeId(news.id)
    this.deps.dispatch({
      type: 'notification',
      emittedAt: Date.now(),
      // Phones know no other source for agent news.
      source: 'agent-task-complete',
      ...(isNotificationSourceEnabled(settings, request.source, agentState)
        ? {}
        : { desktopAllowed: false }),
      title,
      body,
      worktreeId: workspace,
      paneKey: chatPaneKey(session),
      notificationId: id,
      attentionKey: id,
      agentState
    })
  }
}

const alerts = new WeakMap<Runtime, OrchestraPhoneAlerts>()

/** Starts this runtime's announcer once, where the custom files are installed. */
export function startOrchestraPhoneAlerts({
  host,
  catalog,
  events
}: Pick<StructuredChatHostDeps, 'host' | 'catalog' | 'events'>): (sessionId: string) => boolean {
  const runtime = host.service
  let held = alerts.get(runtime)
  if (!held) {
    const started = new OrchestraPhoneAlerts({
      readNotificationSettings: () => host.requireStore().getSettings().notifications,
      readWorkspaceLabels: (workspaceId) =>
        readStructuredAttentionWorkspaceLabels(host.requireStore(), { workspaceId }),
      workspaceOf: (sessionId) =>
        readAgentSessionRecordStore()?.getRecord(sessionId)?.location.workspaceId,
      isWorkspaceMuted: (workspace) => catalog.isWorkspaceNotificationMuted(workspace),
      dispatch: (event) => events.mobileNotifications.dispatch(event)
    })
    held = started
    alerts.set(runtime, started)
    void findCustomRoot().then((root) => {
      if (root) {
        watchOrchestraChats(runtime, started.update)
      }
    })
  }
  const { isPause } = held
  return isPause
}
