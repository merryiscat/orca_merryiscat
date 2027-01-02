import type { OmapiContent } from '#shared/custom/omapi-screen-content'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { OmapiCalendar } from './OmapiCalendar'
import { OmapiProjectList } from './OmapiProjectList'
import { projectColors } from './project-color'
import { OmapiSessionList } from './screens/DashboardScreen'

type Dashboard = OmapiContent<'dashboard'>

const PROJECTS = [
  'billing-service',
  'marketing-site',
  'mobile-app',
  'data-pipeline',
  'docs-portal',
  'search-api',
  'photo-archive',
  'enterprise-billing-reconciliation-service'
].map((name, color) => ({ name, path: `/p/${name}`, color, colored: true }))

const IDLE = [
  'archive-tools',
  'badge-maker',
  'color-notes',
  'desk-booking',
  'event-log',
  'font-server',
  'garden-diary',
  'home-lab'
].map((name, at) => ({ name, path: `/p/${name}`, color: PROJECTS.length + at, colored: false }))

/** Only projects with tasks are colored. */
const MANY_PROJECTS = [...PROJECTS, ...IDLE].sort((a, b) => a.name.localeCompare(b.name))

const SUMMARIES = [
  '결제 취소 화면의 오류를 고쳐 main에 올렸음',
  '소개 페이지를 새 순서로 다시 짰음',
  '',
  '밤마다 도는 집계 작업이 같은 줄을 두 번 세던 것을 고쳤고, 지난달 자료를 다시 돌려 앞뒤 합계가 맞는지 견줘 보는 중이며, 다음은 알림을 붙이는…',
  'Fixed the broken links in the setup guide.',
  '색인 다시 만들기를 마쳤음',
  '',
  '옛 웹훅을 새 대기열로 옮기는 순서를 정했음'
]

const TASKS: readonly [day: number, project: number, title: string][] = [
  [2, 0, 'T1 취소 화면'],
  [3, 0, 'T1 취소 화면'],
  [3, 1, 'T4 소개 페이지'],
  [4, 3, 'T2 집계 고치기'],
  [8, 5, 'T7 색인'],
  [8, 4, 'T3 설치 안내'],
  [8, 2, 'T5 검색 속도'],
  [9, 5, 'T7 색인'],
  [10, 6, 'T1 사진 옮기기'],
  [11, 7, 'T6 웹훅 옮기기'],
  [14, 0, 'T2 영수증'],
  [14, 3, 'T3 알림'],
  [15, 3, 'T3 알림'],
  [15, 1, 'T5 문의 양식'],
  [16, 2, 'T6 오프라인'],
  [16, 4, 'T4 예제'],
  [16, 5, 'T8 동의어'],
  [16, 7, 'T7 점검'],
  [17, 6, 'T2 앨범'],
  [22, 7, 'T7 점검'],
  [23, 0, 'T3 환불']
]
const TODAY = 14

const EVENTS: Dashboard['events'] = [
  ...TASKS.map(([day, at, title]) => ({
    date: `2030-05-${String(day).padStart(2, '0')}`,
    kind: 'task' as const,
    title,
    project: PROJECTS[at].path,
    name: PROJECTS[at].name,
    planned: day > TODAY
  })),
  {
    date: '2030-05-10',
    kind: 'weekly',
    title: '주간보고',
    project: '',
    name: '',
    planned: false
  }
]

const nothing = (): void => {}

function calendar(
  withProject: boolean,
  events: Dashboard['events'],
  projects = PROJECTS
): React.JSX.Element {
  return (
    <OmapiCalendar
      month="2030-05"
      today={`2030-05-${TODAY}`}
      events={events}
      withProject={withProject}
      colors={withProject ? projectColors(projects) : undefined}
      onMonth={nothing}
      onOpen={nothing}
    />
  )
}

export const dashboardCalendar = defineFixture({
  width: 1100,
  render: () => calendar(true, EVENTS)
})

export const crowdedCalendar = defineFixture({
  width: 1100,
  render: () => calendar(true, EVENTS, MANY_PROJECTS)
})

export const roomCalendar = defineFixture({
  width: 1100,
  render: () =>
    calendar(
      false,
      EVENTS.filter((event) => event.project === PROJECTS[0].path)
    )
})

export const sessions = defineFixture({
  width: 800,
  render: () => (
    <OmapiSessionList
      sessions={PROJECTS.map((project, at) => ({ ...project, summary: SUMMARIES[at] }))}
      onOpen={nothing}
    />
  )
})

export const mixedSessions = defineFixture({
  width: 800,
  render: () => (
    <OmapiSessionList
      sessions={MANY_PROJECTS.map((project, at) => ({
        ...project,
        summary: SUMMARIES[at % SUMMARIES.length]
      }))}
      onOpen={nothing}
    />
  )
})

export const noSessions = defineFixture({
  width: 800,
  render: () => (
    <OmapiSessionList
      sessions={PROJECTS.map((project) => ({ ...project, summary: '' }))}
      onOpen={nothing}
    />
  )
})

function answerProjects(projects: readonly { name: string; path: string }[]): void {
  Reflect.set(window.api.runtime, 'call', async ({ method }: { method: string }) => ({
    id: 'fixture',
    ok: true,
    result: method === 'custom.omapi.read' ? { content: { projects } } : { bots: [] },
    _meta: { runtimeId: 'fixture' }
  }))
}

export const projectList = defineFixture({
  width: 260,
  setup: () => answerProjects(PROJECTS),
  render: () => (
    <OmapiProjectList
      location={{ screen: 'room', project: PROJECTS[1].path }}
      target={{ kind: 'local' }}
    />
  )
})

export const mixedProjectList = defineFixture({
  width: 260,
  setup: () => answerProjects(MANY_PROJECTS),
  render: () => (
    <OmapiProjectList
      location={{ screen: 'room', project: PROJECTS[1].path }}
      target={{ kind: 'local' }}
    />
  )
})

export const uncoloredProjectList = defineFixture({
  width: 260,
  setup: () => answerProjects(MANY_PROJECTS.map(({ name, path }) => ({ name, path }))),
  render: () => (
    <OmapiProjectList
      location={{ screen: 'room', project: PROJECTS[1].path }}
      target={{ kind: 'local' }}
    />
  )
})
