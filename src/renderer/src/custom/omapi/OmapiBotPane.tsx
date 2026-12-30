import React, { Suspense, useEffect, useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { structuredAgentSessionTabId } from '../../../../shared/agent-session/view/structured-agent-session-projection'
import type { Bot } from '../../../../shared/bot-types'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { BotAvatar } from '@/components/bots/avatars/BotAvatar'
import { NativeChatComposerEditorOwner } from '@/components/native-chat/composer/editor/native-chat-composer-editor-owner'
import { NativeChatHostOutageOwner } from '@/components/native-chat/host-access/native-chat-host-outage-owner'
import { NativeChatPaneLifetime } from '@/components/native-chat/pane/ownership/native-chat-pane-lifetime'
import { NativeChatViewTabContext } from '@/components/native-chat/pane/ownership/native-chat-view-memory'
import { ActivityPortalContainer } from '@/components/ui/activity-portal-container'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { openBotChat } from '@/lib/bot-catalog'
import { OmapiReadFailure } from './OmapiReadState'

const NativeChatView = lazy(() => import('@/components/native-chat/NativeChatView'))

function BotChat({
  bot,
  sessionId,
  target
}: {
  bot: Bot
  sessionId: string
  target: RuntimeClientTarget
}): React.JSX.Element {
  const tabId = structuredAgentSessionTabId(sessionId)
  const conversation = `${bot.hostId}:${sessionId}`
  const viewTab = useMemo(
    () => ({ tabId, worktreeId: folderWorkspaceKey(bot.folderWorkspaceId), conversation }),
    [tabId, bot.folderWorkspaceId, conversation]
  )
  return (
    <NativeChatViewTabContext value={viewTab}>
      <NativeChatPaneLifetime isVisible shown conversationKey={conversation}>
        <NativeChatHostOutageOwner target={target}>
          <NativeChatComposerEditorOwner>
            <ActivityPortalContainer visible>
              <Suspense fallback={null}>
                <NativeChatView
                  mode="structured"
                  tabId={tabId}
                  sessionId={sessionId}
                  agent={bot.agent}
                  isVisible
                  isFocusedGroup
                  target={target}
                />
              </Suspense>
            </ActivityPortalContainer>
          </NativeChatComposerEditorOwner>
        </NativeChatHostOutageOwner>
      </NativeChatPaneLifetime>
    </NativeChatViewTabContext>
  )
}

type OpenedChat = { botId: string; sessionId: string | null }

/** The bot's own Chat, the same one its page shows. */
export function OmapiBotPane({
  bot,
  target,
  onClose
}: {
  bot: Bot
  target: RuntimeClientTarget
  onClose?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [chat, setChat] = useState<OpenedChat | null>(null)
  const [attempt, setAttempt] = useState(0)
  const { id, hostId } = bot
  useEffect(() => {
    let live = true
    openBotChat({ id, hostId }).then(
      (sessionId) => live && setChat({ botId: id, sessionId }),
      (error: unknown) => {
        console.warn('[omapi] opening the chat failed', error)
        if (live) {
          setChat({ botId: id, sessionId: null })
        }
      }
    )
    return () => {
      live = false
    }
  }, [id, hostId, attempt])
  const current = chat?.botId === id ? chat : null
  return (
    <OmapiSidePane
      title={
        <>
          <BotAvatar bot={bot} className="size-5" />
          <span className="truncate">{bot.name}</span>
        </>
      }
      label={bot.name}
      onClose={onClose}
    >
      {current?.sessionId ? (
        <BotChat key={current.sessionId} bot={bot} sessionId={current.sessionId} target={target} />
      ) : current ? (
        <OmapiReadFailure
          message={t('custom.omapi.chatFailed', "Couldn't open the chat.")}
          onRetry={() => setAttempt((count) => count + 1)}
        />
      ) : null}
    </OmapiSidePane>
  )
}

export function OmapiSidePane({
  title,
  label,
  onClose,
  children
}: {
  title: React.ReactNode
  label: string
  onClose?: () => void
  children: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <aside
      aria-label={label}
      className="flex w-88 shrink-0 flex-col border-l border-border @max-[56rem]/rail-page:hidden"
    >
      <div className="flex h-10.5 shrink-0 items-center gap-2 border-b border-border px-3 text-sm font-medium">
        <div className="flex min-w-0 flex-1 items-center gap-2">{title}</div>
        {onClose ? (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('custom.omapi.closeChat', 'Close chat')}
            onClick={onClose}
          >
            <X />
          </Button>
        ) : null}
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col">{children}</div>
    </aside>
  )
}
