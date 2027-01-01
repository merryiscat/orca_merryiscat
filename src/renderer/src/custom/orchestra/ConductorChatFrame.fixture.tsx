import type { OrchestraTask, OrchestraTaskState } from '#shared/custom/orchestra-chats'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { ConductorChatFrame } from './ConductorChatFrame'
import { followOrchestraChats } from './orchestra-chats-feed'

/** Oldest first, as the host sends them; the numbers show which was handed over later. */
const MIXED: OrchestraTaskState[] = [
  ...Array<OrchestraTaskState>(8).fill('done'),
  'failed',
  ...Array<OrchestraTaskState>(5).fill('done'),
  'working',
  'stopped',
  ...Array<OrchestraTaskState>(5).fill('done'),
  'asks',
  'working',
  'waiting',
  'waiting'
]
const NAMES = [
  '영수증 화면 고치기',
  '검색 색인 다시 만들기',
  '설치 안내의 끊어진 링크를 찾아 모두 새 주소로 바꾸기',
  '사진 옮기기',
  '문의 양식 다듬기'
]

const tasksOf = (states: readonly OrchestraTaskState[]): OrchestraTask[] =>
  states.map((state, at) => ({
    id: `task-${at + 1}`,
    name: `${at + 1}. ${NAMES[at % NAMES.length]}`,
    state
  }))

let stopFollowing: (() => void) | undefined

function conductorChat(
  states: readonly OrchestraTaskState[],
  {
    width,
    height,
    open = false,
    scrolled = false
  }: { width: number; height: number; open?: boolean; scrolled?: boolean }
) {
  return defineFixture({
    width,
    setup: () => {
      window.api.runtime.subscribe = async (_call, onResponse) => {
        onResponse({
          id: 'fixture',
          ok: true,
          result: {
            type: 'chats',
            chats: [
              {
                sessions: ['fixture-chat'],
                workspace: 'fixture-workspace',
                running: true,
                tasks: tasksOf(states),
                asks: [],
                reports: []
              }
            ]
          },
          _meta: { runtimeId: 'fixture' }
        })
        return { unsubscribe: () => {}, sendBinary: () => {} }
      }
      stopFollowing?.()
      stopFollowing = followOrchestraChats('', () => {})
    },
    render: () => (
      <div style={{ height }}>
        <ConductorChatFrame target={{ kind: 'local' }} sessionId="fixture-chat">
          <div className="flex-1" />
        </ConductorChatFrame>
      </div>
    ),
    interact: async (frame) => {
      if (!open) {
        return
      }
      frame.querySelector<HTMLElement>('[data-slot="collapsible-trigger"]')?.click()
      await new Promise((resolve) => setTimeout(resolve, 300))
      if (scrolled) {
        frame.querySelector('.scrollbar-sleek')?.scrollTo({ top: 10_000 })
      }
    }
  })
}

export const folded = conductorChat(MIXED, { width: 800, height: 620 })
export const unfolded = conductorChat(MIXED, { width: 800, height: 840, open: true })
export const unfoldedEnd = conductorChat(MIXED, {
  width: 800,
  height: 620,
  open: true,
  scrolled: true
})
export const nothingDone = conductorChat(['waiting', 'working'], { width: 800, height: 240 })
export const allDone = conductorChat(['done', 'done'], { width: 800, height: 240 })
export const narrow = conductorChat(MIXED, { width: 480, height: 160 })
