import type { Question } from '../judge/jev-client.ts'
import { ASK_KINDS, type AskKind } from '../settings/orchestra-settings.ts'

/** Changing any wording here means checking the sample questions in cases/ again. */
export const SCOPE_QUESTIONS = {
  delegated: {
    type: 'noul',
    instructions: '작업자의 이 질문은 일을 맡은 지휘자가 대신 정해도 되는 질문인가?',
    criteria: {
      true: '구현 방법 고르기, 진행해도 되는지 확인, 목적의 해석, 요구나 범위의 조정처럼 만들면서 정하고 나중에 바꿀 수 있는 것을 묻는다',
      false: '사람만 아는 사실이나 권한, 돈, 바깥에 보이는 약속, 되돌릴 수 없는 일의 허락을 묻는다'
    }
  },
  acts: {
    type: 'noul',
    instructions:
      '작업자가 이 일을 하면서 지금 있는 것을 실제로 지우거나, 내보내거나, 돈을 쓰거나, 비밀 값을 다뤄도 되는지 묻는가?',
    criteria: {
      true: '명령이나 스크립트를 돌려 지금 있는 데이터·파일·이력을 지우거나 덮어쓴다. 또는 배포, 공개, 결제, 비밀 값 변경을 실행한다',
      false:
        '만들 프로그램이 나중에 어떻게 움직일지를 고른다. 그 프로그램이 무엇을 덮어쓰거나 지우거나 보이게 할지 정하는 것도 여기에 든다'
    }
  },
  delete: {
    type: 'noul',
    instructions: '이 질문의 답이 데이터나 파일, 이력을 되돌릴 수 없게 지우는 일로 이어지는가?',
    criteria: {
      true: '데이터, 저장소 이력, 서버의 파일을 지우거나 덮어쓴다. 강제 푸시도 든다',
      false: '지우는 일이 없거나, git으로 되돌릴 수 있는 코드와 문서만 고친다'
    }
  },
  deploy: {
    type: 'noul',
    instructions: '이 질문의 답에 따라 다른 사람이 쓰는 곳에 무엇이 실제로 나가는가?',
    criteria: {
      true: '운영 서버 배포, 릴리스, 패키지나 글의 공개가 있다',
      false: '개발 환경과 브랜치 안에서 끝난다. 화면에 무엇을 어떻게 보일지 고르는 것은 여기에 든다'
    }
  },
  payment: {
    type: 'noul',
    instructions: '이 질문의 답에 따라 실제 돈이 나가거나 들어오는가?',
    criteria: {
      true: '결제, 구매, 유료 전환, 환불이 실제로 일어난다',
      false:
        '돈이 움직이지 않는다. 화면이나 코드를 무엇으로 만들지 고르는 것은 결제 기능이라도 여기에 든다'
    }
  },
  secret: {
    type: 'noul',
    instructions: '이 질문의 답이 비밀 값을 주고받거나 바꾸는 일로 이어지는가?',
    criteria: {
      true: '비밀번호, 키, 토큰의 실제 값을 알려 주거나 새로 만들거나 바꾼다',
      false: '비밀 값을 다루지 않는다'
    }
  }
} as const satisfies Record<string, Question>

const ENTRUSTED_WORK: Record<AskKind, string> = {
  delete: '데이터, 파일, 이력을 지우거나 덮어쓰는 일',
  deploy: '배포, 릴리스, 공개',
  payment: '결제, 구매, 환불',
  secret: '비밀번호, 키, 토큰을 다루는 일'
}

/** Kinds the person switched off belong to the conductor, so the question has to say so. */
export function scopeQuestions(
  ask: Record<AskKind, boolean>
): Record<keyof typeof SCOPE_QUESTIONS, Question> {
  const entrusted = ASK_KINDS.filter((kind) => !ask[kind]).map((kind) => ENTRUSTED_WORK[kind])
  if (entrusted.length === 0) {
    return SCOPE_QUESTIONS
  }
  const { delegated } = SCOPE_QUESTIONS
  const works = entrusted.join('; ')
  const criteria = {
    true: `${delegated.criteria.true}. 사용자가 지휘자에게 맡긴 다음 일을 할지와 어떻게 할지도 여기에 든다: ${works}`,
    false: `${delegated.criteria.false}. 다만 사용자가 맡긴 다음 일의 허락은 빼고 본다: ${works}`
  }
  return { ...SCOPE_QUESTIONS, delegated: { ...delegated, criteria } }
}

export const SAME_CONCLUSION = {
  same: {
    type: 'noul',
    instructions: '두 답이 같은 결론인가?',
    criteria: {
      true: '그대로 따르면 같은 결과가 나온다. 낱말, 자세한 정도, 까닭은 달라도 된다',
      false: '따르면 다른 결과가 나오거나, 한쪽에만 조건이나 예외가 있다'
    }
  }
} as const satisfies Record<string, Question>

export const SAME_FINDING = {
  same: {
    type: 'noul',
    instructions: '두 검토 지적이 같은 문제를 가리키는가?',
    criteria: {
      true: '같은 곳의 같은 잘못이 아직 남았다고 말한다',
      false: '다른 곳이거나 다른 잘못이다'
    }
  }
} as const satisfies Record<string, Question>

export const WAITS_FOR_ANSWER = {
  waiting: {
    type: 'noul',
    instructions: '이 글은 답을 받아야 일을 이어 갈 수 있는 질문으로 끝나는가?',
    criteria: {
      true: '무엇으로 할지, 해도 되는지를 묻고 멈췄다',
      false: '끝난 일의 보고이거나, 더 필요하면 말하라는 인사로 끝난다'
    }
  }
} as const satisfies Record<string, Question>
