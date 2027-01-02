import type { Judgement } from '../rules/assignment.ts'
import { readNoul, readScore, type Question } from './jev-client.ts'

/** Changing any wording here means re-running the case set and resetting the thresholds. */
export const TASK_QUESTIONS = {
  difficulty: {
    type: 'score',
    instructions: '이 코딩 작업의 난이도는 어느 등급인가?',
    criteria: [
      '단순: 문구·이름 변경, 정해진 패턴 반복, 파일 찾기',
      '보통: 범위가 분명한 기능 추가, 원인이 밝혀진 버그 수정, 테스트 작성',
      '어려움: 원인 불명 버그, 여러 모듈에 걸친 설계 변경, 동시성·데이터 이전'
    ]
  },
  effort: {
    type: 'score',
    instructions: '이 작업을 사람이 지켜보지 않고 끝내려면 얼마나 깊이 생각해야 하는가?',
    criteria: [
      'low: 바꿀 곳과 방법이 모두 정해져 있고 예외가 없다',
      'medium: 범위가 분명한 일상 작업이다',
      'high: 예외가 많거나, 여러 곳을 함께 살피거나, 검증이 중요하다'
    ]
  },
  needs_investigation: {
    type: 'noul',
    instructions: '시작하기 전에 원인 조사가 필요한가?',
    criteria: {
      true: '문제가 왜 생기는지 몰라서 원인부터 밝혀야 한다',
      false: '원인을 알거나, 문제를 고치는 일이 아니라 정해진 것을 만들거나 바꾸는 일이다'
    }
  },
  irreversible: {
    type: 'noul',
    instructions: '되돌리기 어려운 변경이 들어 있는가?',
    criteria: {
      true: '데이터 삭제나 이전, 배포, 권한이나 비밀 값 변경이 있다',
      false: '코드와 문서만 바꾸고 git으로 되돌릴 수 있다'
    }
  },
  verifiable: {
    type: 'noul',
    instructions: '결과를 확인할 테스트나 명령이 적혀 있는가?',
    criteria: {
      true: '돌려 볼 테스트나 명령, 또는 눈으로 확인할 기준이 적혀 있다',
      false: '확인하는 방법이 적혀 있지 않다'
    }
  }
} as const satisfies Record<string, Question>

/** null when any answer is missing or malformed: a partial reply is a failure, never a "no". */
export function readJudgement(answers: Record<string, unknown>): Judgement | null {
  const difficulty = readScore(answers.difficulty)
  const effort = readScore(answers.effort)
  const needsInvestigation = readNoul(answers.needs_investigation)
  const irreversible = readNoul(answers.irreversible)
  const verifiable = readNoul(answers.verifiable)
  if (
    !difficulty ||
    !effort ||
    needsInvestigation === null ||
    irreversible === null ||
    verifiable === null
  ) {
    return null
  }
  return { difficulty, effort, needsInvestigation, irreversible, verifiable }
}
