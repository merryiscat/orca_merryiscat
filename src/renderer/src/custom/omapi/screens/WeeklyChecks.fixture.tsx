import { defineFixture } from '@/component-fixtures/component-fixture'
import { RailPage } from '@/components/rail-page/RailPage'
import { OmapiSidePane } from '../OmapiBotPane'
import { WeeklyChecks, WeeklyPanes } from './WeeklyScreen'

type Checks = React.ComponentProps<typeof WeeklyChecks>

const QUESTIONS: Checks['questions'] = [
  {
    uid: 'item-1',
    title: '예보 카드 새로 고치기',
    question: {
      eventId: 'e1',
      text: '예보를 몇 시간마다 새로 받을까요?',
      decisions: [
        {
          question: '예보를 몇 시간마다 새로 받을까요?',
          replies: [
            { label: '세 시간', recommended: true },
            { label: '한 시간', recommended: false }
          ]
        }
      ]
    }
  },
  {
    uid: 'item-2',
    title: '지난 예보 지우기',
    question: { eventId: 'e2', text: '지난 예보는 언제 지울까요?' }
  }
]

const OPEN = [
  '비 오는 날 아이콘이 밤에도 잘 보이는지',
  '지역을 바꾼 뒤 앱을 껐다 켜도 고른 지역의 예보가 먼저 나오고, 위젯도 같은 지역으로 바뀌는지 휴대폰에서 보기',
  'Check the hourly chart on a small phone'
]
const CLOSED = ['기온 단위를 바꾸면 모든 카드가 함께 바뀌는지', '알림이 아침 일곱 시에 오는지']

const checks = (props: Partial<Checks>) =>
  defineFixture({
    width: 760,
    render: () => (
      <div className="flex flex-col gap-8">
        <WeeklyChecks
          questions={[]}
          open={OPEN}
          closed={CLOSED}
          onOpenBot={() => {}}
          onWrite={() => {}}
          {...props}
        />
      </div>
    )
  })

export const withQuestions = checks({ questions: QUESTIONS })
export const checksOnly = checks({})
export const withoutBot = checks({ onWrite: undefined })
export const nothingOpen = checks({ open: [], closed: [] })

const page = (width: number, botOpen: boolean) =>
  defineFixture({
    width,
    render: () => (
      <div className="flex h-96">
        <RailPage>
          <div className="flex min-h-0 flex-1">
            <WeeklyPanes
              botOpen={botOpen}
              onBack={() => {}}
              list={
                <WeeklyChecks
                  questions={QUESTIONS}
                  open={OPEN}
                  closed={CLOSED}
                  onOpenBot={() => {}}
                  onWrite={() => {}}
                />
              }
              bot={
                <OmapiSidePane label="하늘날씨 담당" title="하늘날씨 담당">
                  {null}
                </OmapiSidePane>
              }
            />
          </div>
        </RailPage>
      </div>
    )
  })

export const widePage = page(1200, true)
export const narrowPage = page(560, false)
export const narrowPageBot = page(560, true)
