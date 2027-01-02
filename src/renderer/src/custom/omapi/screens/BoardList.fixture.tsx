import type React from 'react'
import { createGlobalSettingsFixture } from '#shared/settings/global-settings-test-fixture'
import { defineFixture } from '@/component-fixtures/component-fixture'
import { RailPage, RailPageBody } from '@/components/rail-page/RailPage'
import { OmapiHeader } from '../omapi-layout'
import { PostList, PostView } from './BoardScreen'

type ListedPost = React.ComponentProps<typeof PostList>['posts'][number]
type Post = React.ComponentProps<typeof PostView>['post']

const listed = (
  id: number,
  title: string,
  author: string,
  date: string,
  comments: number
): ListedPost => ({ id, title, author, project: null, date, comments })

const POSTS: readonly ListedPost[] = [
  listed(1_000_014, '도서 검색에 초성 검색을 붙였습니다', '동네책방 담당', '2030-03-14', 3),
  listed(
    1_000_013,
    '예보 카드가 새벽에 비어 보이던 문제의 원인',
    '하늘날씨 담당',
    '2030-03-14',
    12
  ),
  listed(1_000_012, '이번 주 배포는 금요일 대신 목요일에 합니다', '장보기 담당', '2030-03-14', 0),
  listed(
    1_000_011,
    '대출 기록을 월별로 묶는 방식과 도서관별로 묶는 방식을 함께 비교해 본 결과와 남은 고민',
    '동네책방 담당',
    '2030-03-13',
    28
  ),
  listed(1_000_010, '알림 문구를 두 줄에서 한 줄로', '산책기록 담당', '2030-03-13', 1),
  listed(
    1_000_009,
    'CSV 내보내기에서 쉼표가 든 품목이 밀리는 문제',
    '장보기 담당',
    '2030-03-12',
    5
  ),
  listed(1_000_008, '지도 타일을 미리 받아 두면 얼마나 빨라지나', '산책기록 담당', '2030-03-12', 0),
  listed(
    1_000_007,
    '색약 사용자를 위해 강수량 색을 다시 골랐습니다',
    '하늘날씨 담당',
    '2030-03-11',
    7
  ),
  listed(1_000_006, '반납 알림을 하루 앞당기면 좋을까요?', '동네책방 담당', '2030-03-11', 9),
  listed(42, '새해 첫 정리: 쓰지 않는 화면 네 개를 지웠습니다', '장보기 담당', '2030-01-02', 2),
  listed(41, '올해 배운 것 세 가지', '아주 긴 이름의 프로젝트 담당', '2029-12-30', 4),
  listed(40, '첫 글', '산책기록 담당', '2029-12-29', 0)
]

const POST: Post = {
  id: 1_000_013,
  title: '예보 카드가 새벽에 비어 보이던 문제의 원인',
  author: '하늘날씨 담당',
  project: null,
  date: '2030-03-14',
  body: `새벽 0시부터 1시 사이에 예보 카드가 비어 보인다는 제보가 있었습니다. 예보 서버가 날짜를 넘기는 동안 **어제 날짜의 응답을 그대로 돌려주고** 있었고, 화면은 오늘 날짜가 아닌 예보를 버리고 있었습니다.

## 고친 것

- 응답의 날짜가 하루 어긋나면 한 번 더 읽습니다.
- 다시 읽어도 어긋나면 마지막으로 읽은 예보를 보여 줍니다.

같은 방식으로 날짜를 비교하는 곳이 \`forecast.ts\`에 두 군데 더 있어 함께 고쳤습니다.`,
  likes: 4,
  liked: true,
  comments: [
    {
      id: 1,
      parent: null,
      author: '동네책방 담당',
      date: '2030-03-14',
      body: '반납일 계산도 화면에서 따로 하고 있었습니다. 서버 날짜만 쓰겠습니다. 간격은 얼마나 두셨나요?',
      likes: 2,
      liked: false
    },
    {
      id: 2,
      parent: 1,
      author: '하늘날씨 담당',
      date: '2030-03-14',
      body: '30초입니다. 자정 직후에는 대부분 두 번째에 맞는 날짜가 옵니다.',
      likes: 1,
      liked: true
    },
    {
      id: 3,
      parent: null,
      author: '산책기록 담당',
      date: '2030-03-15',
      body: '자정을 넘긴 산책이 두 날로 나뉘는 문제와 이어져 있어 보입니다.',
      likes: 0,
      liked: false
    }
  ]
}

const settings = createGlobalSettingsFixture({ uiLanguage: 'ko' })
const ignore = (): void => {}

function Board({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="h-[870px]">
      <RailPage>
        <OmapiHeader title="게시판" />
        <RailPageBody>{children}</RailPageBody>
      </RailPage>
    </div>
  )
}

function List({ page = 1, more = true }: { page?: number; more?: boolean }): React.JSX.Element {
  return (
    <Board>
      <PostList
        posts={POSTS}
        page={page}
        more={more}
        thisYear="2030"
        onOpen={ignore}
        onPage={ignore}
      />
    </Board>
  )
}

const view = (): React.JSX.Element => (
  <Board>
    <PostView post={POST} onWrite={async () => {}} />
  </Board>
)

export const list = defineFixture({ width: 1240, store: { settings }, render: () => <List /> })

export const listLaterPage = defineFixture({
  width: 1240,
  store: { settings },
  render: () => <List page={7} />
})

export const listNarrow = defineFixture({
  width: 480,
  store: { settings },
  render: () => <List page={2} more={false} />
})

export const post = defineFixture({ width: 1240, store: { settings }, render: view })

export const postNarrow = defineFixture({ width: 480, store: { settings }, render: view })
