import type { ReactNode } from 'react'
import { ChevronRight, Settings } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { appStoreActions } from '@/store/actions'
import {
  TASK_STATES,
  type OrchestraTask,
  type OrchestraTaskState
} from '#shared/custom/orchestra-chats'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import { ConductorChatContext } from './conductor-chat-context'
import { useOrchestraChat } from './orchestra-chats-feed'
import { orderOrchestraTasks } from './orchestra-task-order'

const STATE_COLOR: Record<OrchestraTaskState, string> = {
  asks: 'text-agent-question-text',
  working: 'text-agent-working-text',
  waiting: 'text-muted-foreground',
  done: 'text-status-success',
  stopped: 'text-muted-foreground',
  failed: 'text-destructive'
}

function stateLabel(t: Translate, state: OrchestraTaskState): string {
  switch (state) {
    case 'asks':
      return t('custom.orchestra.state.asks', 'Needs an answer')
    case 'working':
      return t('custom.orchestra.state.working', 'In progress')
    case 'waiting':
      return t('custom.orchestra.state.waiting', 'Waiting')
    case 'done':
      return t('custom.orchestra.state.done', 'Done')
    case 'stopped':
      return t('custom.orchestra.state.stopped', 'Stopped')
    case 'failed':
      return t('custom.orchestra.state.failed', 'Failed')
  }
}

function openOrchestraSettings(): void {
  appStoreActions.openSettingsTarget({ pane: 'orchestration', repoId: null })
  appStoreActions.openSettingsPage()
}

function DoneTasks({ tasks }: { tasks: readonly OrchestraTask[] }): React.JSX.Element {
  const t = useTranslate()
  return (
    <Collapsible>
      <CollapsibleTrigger variant="full-bleed-row">
        <span className="flex items-center gap-1 px-3 text-xs font-medium text-muted-foreground">
          <ChevronRight className="size-3.5 shrink-0 transition-transform group-data-[state=open]:rotate-90 motion-reduce:transition-none" />
          {stateLabel(t, 'done')}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent animation="collapse">
        <ul>
          {tasks.map((task) => (
            <li key={task.id} className="px-3 py-1.5 text-sm break-words">
              {task.name}
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Beside a wide chat the tasks are a list; above a narrow one, one line of states. */
function OrchestraTasks({ tasks }: { tasks: readonly OrchestraTask[] }): React.JSX.Element {
  const t = useTranslate()
  const title = t('custom.orchestra.tasks', 'Tasks')
  const settings = t('custom.orchestra.settings', 'Orchestra settings')
  const { unfinished, done } = orderOrchestraTasks(tasks)
  return (
    <aside
      aria-label={title}
      className="flex shrink-0 items-center gap-3 border-b border-border px-3 py-1 text-xs @3xl:order-last @3xl:w-60 @3xl:flex-col @3xl:items-stretch @3xl:gap-0 @3xl:border-b-0 @3xl:border-l @3xl:p-0"
    >
      <ul className="flex min-w-0 flex-1 gap-3 overflow-hidden whitespace-nowrap @3xl:hidden">
        {TASK_STATES.map((state) => {
          const count = tasks.filter((task) => task.state === state).length
          return count > 0 ? (
            <li key={state} className={STATE_COLOR[state]}>
              {stateLabel(t, state)} {count}
            </li>
          ) : null
        })}
      </ul>
      <div className="flex shrink-0 items-center justify-between @3xl:h-9 @3xl:pr-1.5 @3xl:pl-3">
        <h2 className="hidden font-medium text-muted-foreground @3xl:block">{title}</h2>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={settings}
              onClick={openOrchestraSettings}
            >
              <Settings className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{settings}</TooltipContent>
        </Tooltip>
      </div>
      <div className="scrollbar-sleek hidden min-h-0 flex-1 overflow-y-auto pb-2 @3xl:block">
        <ul>
          {unfinished.map((task) => (
            <li key={task.id} className="space-y-0.5 px-3 py-1.5">
              <div className="text-sm break-words">{task.name}</div>
              <div className={STATE_COLOR[task.state]}>{stateLabel(t, task.state)}</div>
            </li>
          ))}
        </ul>
        {done.length > 0 ? <DoneTasks tasks={done} /> : null}
      </div>
    </aside>
  )
}

/** One tree for every chat, so a chat that starts conducting keeps its transcript mounted. */
export function ConductorChatFrame({
  target,
  sessionId,
  children
}: {
  target: RuntimeClientTarget
  sessionId: string
  children: ReactNode
}): React.JSX.Element {
  const { chat } = useOrchestraChat(target, sessionId)
  return (
    <ConductorChatContext.Provider value={chat}>
      <div className={chat ? '@container flex h-full min-h-0 w-full min-w-0' : 'contents'}>
        <div
          className={cn(chat ? 'flex min-h-0 min-w-0 flex-1 flex-col @3xl:flex-row' : 'contents')}
        >
          {chat ? <OrchestraTasks key={`tasks:${chat.sessions[0]}`} tasks={chat.tasks} /> : null}
          <div key="chat" className={chat ? 'relative flex min-h-0 min-w-0 flex-1' : 'contents'}>
            {children}
          </div>
        </div>
      </div>
    </ConductorChatContext.Provider>
  )
}
