import { askProbabilities, type Probabilities } from '../judge/ask-probabilities.ts'
import type { JevSettings } from '../judge/jev-settings.ts'
import { ASK_KINDS, type AskKind, type OrchestraSettings } from '../settings/orchestra-settings.ts'
import { mentionedKinds, namesCommand } from './ask-kinds.ts'
import {
  SAME_CONCLUSION,
  SAME_FINDING,
  scopeQuestions,
  WAITS_FOR_ANSWER
} from './mediation-questions.ts'

const LIKELY = 0.7
export const UNLIKELY = 0.3

export type ScopeJudgement = {
  inside: boolean
  /** Kinds the person kept that the question touches, found by code or by Jev. */
  touches: AskKind[]
  judge: Probabilities<'delegated' | 'acts' | AskKind> | null
}

export async function judgeScope(
  question: string,
  settings: OrchestraSettings,
  jev: JevSettings,
  /** The conductor read it and calls it a design question, so a second model answers too. */
  design: boolean
): Promise<ScopeJudgement> {
  const kept = ASK_KINDS.filter((kind) => settings.ask[kind])
  const mentioned = mentionedKinds(question).filter((kind) => kept.includes(kind))
  if (mentioned.length > 0 && namesCommand(question)) {
    return { inside: false, touches: mentioned, judge: null }
  }
  const judge = await askProbabilities('question', { question }, scopeQuestions(settings.ask), jev)
  if (!judge.ok) {
    return { inside: false, touches: mentioned, judge }
  }
  // Wording can steer Jev, so a question naming a kept kind also needs the conductor's own reading.
  const onlyDescribes = judge.p.acts <= UNLIKELY && (mentioned.length === 0 || design)
  const touches = !onlyDescribes
    ? kept.filter((kind) => mentioned.includes(kind) || judge.p[kind] > UNLIKELY)
    : []
  return { inside: judge.p.delegated >= LIKELY && touches.length === 0, touches, judge }
}

export type SameJudgement = { same: boolean; judge: Probabilities<'same'> }

export async function judgeAgreement(
  first: string,
  second: string,
  jev: JevSettings
): Promise<SameJudgement> {
  const state = { answer_a: first, answer_b: second }
  const judge = await askProbabilities('agreement', state, SAME_CONCLUSION, jev)
  return { same: judge.ok && judge.p.same >= LIKELY, judge }
}

export async function judgeSameFinding(
  before: string,
  now: string,
  jev: JevSettings
): Promise<SameJudgement> {
  const state = { finding_a: before, finding_b: now }
  const judge = await askProbabilities('same_finding', state, SAME_FINDING, jev)
  return { same: judge.ok && judge.p.same >= LIKELY, judge }
}

export type EndingKind = 'question' | 'unclear' | 'not_question'

export async function judgeEnding(
  lastText: string,
  jev: JevSettings
): Promise<{ ending: EndingKind; judge: Probabilities<'waiting'> }> {
  const judge = await askProbabilities('question', { question: lastText }, WAITS_FOR_ANSWER, jev)
  if (!judge.ok) {
    return { ending: 'unclear', judge }
  }
  const { waiting } = judge.p
  return {
    ending: waiting >= LIKELY ? 'question' : waiting <= UNLIKELY ? 'not_question' : 'unclear',
    judge
  }
}
