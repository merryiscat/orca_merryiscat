import { askJev, type FailureReason } from './judge/jev-client.ts'
import type { JevSettings } from './judge/jev-settings.ts'
import { prepareState } from './judge/outgoing-state.ts'
import { readJudgement, TASK_QUESTIONS } from './judge/task-questions.ts'
import {
  assignFromGuess,
  assignFromJudgement,
  assignReview,
  assignSenior,
  onModel,
  type Assignment,
  type Model,
  type TaskKind,
  type TierModels,
  type Tier,
  type Triple
} from './rules/assignment.ts'

export type TaskSummary = { goal: string; scope?: string[]; verify?: string; notes?: string }

export type AssignRequest = {
  kind: TaskKind
  summary: TaskSummary
  /** The conductor's own estimate; it takes over whenever Jev cannot answer. */
  guess: Tier
  seniorModel?: Model
  /** The guess is the tier the reviewed work was given, so it decides. */
  followsGuess?: boolean
}

export type JudgeRecord =
  | {
      ok: true
      model: string
      versionMatches: boolean
      difficulty: Triple
      effort: Triple
      needs_investigation: number
      irreversible: number
      verifiable: number
      codeRemoved: number
      ms: number
    }
  | {
      ok: false
      reason: FailureReason | 'settings' | 'secret' | 'empty'
      detail?: string
      status?: number
      ms?: number
    }

export type AssignDecision = { judge: JudgeRecord | null; guess: Tier; rule: Assignment }

export async function assignTask(
  request: AssignRequest,
  settings: JevSettings,
  timeoutMs?: number,
  models?: TierModels
): Promise<AssignDecision> {
  const { guess, kind, seniorModel } = request
  if (kind === 'review' || kind === 'judge') {
    const rule = request.followsGuess ? assignReview(guess, models) : assignSenior(seniorModel)
    return { judge: null, guess, rule }
  }
  const named = (rule: Assignment): Assignment =>
    kind === 'integrate' && seniorModel ? onModel(rule, seniorModel) : rule
  const failed = (judge: Extract<JudgeRecord, { ok: false }>): AssignDecision => ({
    judge,
    guess,
    rule: named(assignFromGuess(guess, models))
  })

  const outgoing = prepareState('assignment', request.summary)
  if (!outgoing.ok) {
    return failed(outgoing)
  }
  if (!settings.ok) {
    return failed(settings)
  }
  const reply = await askJev(settings.endpoint, outgoing.state, TASK_QUESTIONS, timeoutMs)
  if (!reply.ok) {
    return failed(reply)
  }
  const judgement = readJudgement(reply.answers)
  if (!judgement) {
    return failed({ ok: false, reason: 'bad_answer', ms: reply.ms })
  }
  return {
    judge: {
      ok: true,
      model: reply.model,
      versionMatches: reply.model === settings.endpoint.model,
      difficulty: judgement.difficulty,
      effort: judgement.effort,
      needs_investigation: judgement.needsInvestigation,
      irreversible: judgement.irreversible,
      verifiable: judgement.verifiable,
      codeRemoved: outgoing.removed,
      ms: reply.ms
    },
    guess,
    rule: named(assignFromJudgement(judgement, models))
  }
}
