import { defineFixture } from '../../../component-fixtures/component-fixture'
import { LabSideList } from './LabScreen'

type Doc = React.ComponentProps<typeof LabSideList>['docs'][number]

const REPORTS = [
  '검색 색인을 나눠 담는 방법 세 가지를 견준 기록',
  '긴 대화 요약',
  '작은 모델로 분류를 먼저 거르면 비용이 얼마나 주는가',
  'Vector stores for small teams: what we tried and what we kept',
  '도구 호출 실패 모음',
  '평가 자료를 다시 쓰는 법과 섞이지 않게 두는 법'
]
const WEEKLY = ['12월 넷째 주', '12월 셋째 주', '12월 둘째 주에 읽은 글과 다음 주에 볼 것']
const HEADINGS = [
  '한 줄 요약',
  '무엇을 견주었나',
  '크기를 바꿔 가며 잰 결과와 그 까닭',
  '남은 질문',
  '참고한 글'
]

const docsOf = (group: Doc['group'], titles: readonly string[]): Doc[] =>
  titles.map((title, index) => ({ path: `${group}/${index}.md`, title, date: '', group }))

function sideList({
  height,
  docs,
  headings
}: {
  height: number
  docs: Doc[]
  headings: readonly string[]
}) {
  return defineFixture({
    width: 288,
    render: () => (
      <div className="flex" style={{ height }}>
        <LabSideList
          docs={docs}
          current="report/2.md"
          headings={headings}
          onOpen={() => {}}
          onShowHeading={() => {}}
        />
      </div>
    )
  })
}

const DOCS = [...docsOf('report', REPORTS), ...docsOf('weekly', WEEKLY)]

export const groups = sideList({ height: 640, docs: DOCS, headings: HEADINGS })
/** Both halves overflow: the outline keeps its place while the documents scroll. */
export const crowded = sideList({
  height: 480,
  docs: DOCS,
  headings: [...HEADINGS, ...HEADINGS, ...HEADINGS]
})
export const noOutline = sideList({ height: 480, docs: DOCS, headings: [] })
