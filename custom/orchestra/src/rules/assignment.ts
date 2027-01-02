export const TIERS = ['easy', 'normal', 'hard'] as const
export type Tier = (typeof TIERS)[number]

export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type Effort = (typeof EFFORTS)[number]

export type TaskKind = 'work' | 'integrate' | 'review' | 'judge'
export const MODELS = ['sonnet', 'opus', 'fable', 'gpt-6.3-astra'] as const
export type Model = (typeof MODELS)[number]

export function isModel(value: unknown): value is Model {
  return MODELS.some((model) => model === value)
}

/** Who gives a second opinion: one model asked twice would only agree with itself. */
export function otherClaude(model: string): Model {
  return model === 'opus' ? 'sonnet' : 'opus'
}

/** Probabilities of the three options, lowest option first. */
export type Triple = readonly [number, number, number]

export type Judgement = {
  difficulty: Triple
  effort: Triple
  needsInvestigation: number
  irreversible: number
  verifiable: number
}

export type Assignment = {
  agent: 'claude' | 'codex'
  model: Model
  effort: Effort
  /** null for work that is never graded (judging, a review the plan wrote). */
  tier: Tier | null
  /** A reviewer has to look, even at easy work its own checks would settle. */
  review: boolean
  why: string[]
}

export type TierModels = Record<Tier, Model>
export const DEFAULT_MODELS: TierModels = { easy: 'sonnet', normal: 'opus', hard: 'fable' }
const EFFORT_WITHOUT_JUDGEMENT: Record<Tier, Effort> = {
  easy: 'low',
  normal: 'medium',
  hard: 'high'
}

/** Below these the lowest / middle option is not trusted. */
const TRUSTED_FROM = [0.85, 0.6] as const
/** Below this hard work stays on the normal tier: its model is the scarce one. */
const HARD_FROM = 0.7
const SIGNAL_CLEAR = 0.3
const SIGNAL_HIT = 0.7

type OptionIndex = 0 | 1 | 2

/** The first of equals wins, so list the higher option first. */
function highest(options: readonly [OptionIndex, ...OptionIndex[]], of: Triple): OptionIndex {
  return options.reduce((best, option) => (of[option] > of[best] ? option : best))
}

function pickOption(probabilities: Triple): { index: OptionIndex; unsure: boolean } {
  // Ties go to the higher option: guessing low costs more than guessing high.
  const top = highest([2, 1, 0], probabilities)
  const second = highest(top === 2 ? [1, 0] : top === 1 ? [2, 0] : [2, 1], probabilities)
  const unsure = top !== 2 && probabilities[top] < TRUSTED_FROM[top]
  return { index: unsure && second > top ? second : top, unsure }
}

function agentFor(model: Model): Assignment['agent'] {
  return model === 'gpt-6.3-astra' ? 'codex' : 'claude'
}

export function assignFromJudgement(
  judgement: Judgement,
  models: TierModels = DEFAULT_MODELS
): Assignment {
  const why: string[] = []
  const difficulty = pickOption(judgement.difficulty)
  const effort = pickOption(judgement.effort)
  if (difficulty.unsure) {
    why.push('difficulty_unsure')
  }
  if (effort.unsure) {
    why.push('effort_unsure')
  }

  let tier: Tier = TIERS[difficulty.index]
  let raiseEffort = false
  const between = (value: number): boolean => value > SIGNAL_CLEAR && value < SIGNAL_HIT

  if (judgement.needsInvestigation >= SIGNAL_HIT) {
    tier = 'hard'
    why.push('needs_investigation')
  } else {
    if (tier === 'hard' && judgement.difficulty[2] < HARD_FROM) {
      tier = 'normal'
      raiseEffort = true
      why.push('hard_unsure')
    }
    if (between(judgement.needsInvestigation)) {
      raiseEffort = true
      why.push('needs_investigation_unsure')
    }
  }

  const irreversible = judgement.irreversible >= SIGNAL_HIT
  if (irreversible || between(judgement.irreversible)) {
    raiseEffort = true
    why.push(irreversible ? 'irreversible' : 'irreversible_unsure')
  }
  // A review cannot undo a deletion or a deploy, so the lowest model never does one.
  if (irreversible && tier === 'easy') {
    tier = 'normal'
  }

  const notVerifiable = judgement.verifiable <= SIGNAL_CLEAR
  if (notVerifiable || between(judgement.verifiable)) {
    raiseEffort = true
    why.push(notVerifiable ? 'not_verifiable' : 'verifiable_unsure')
  }
  const review = irreversible || notVerifiable

  // One step however many signals fire: they overlap, and stacking would put easy work on max.
  const step = effort.index + (raiseEffort ? 1 : 0)
  const model = models[tier]
  return { agent: agentFor(model), model, effort: EFFORTS[step]!, tier, review, why }
}

/** A guess of hard is no evidence of it, so that work starts on the normal tier too. */
export function assignFromGuess(guess: Tier, models: TierModels = DEFAULT_MODELS): Assignment {
  const tier = guess === 'hard' ? 'normal' : guess
  const model = models[tier]
  return {
    agent: agentFor(model),
    model,
    effort: EFFORT_WITHOUT_JUDGEMENT[guess],
    tier,
    review: false,
    why: guess === 'hard' ? ['judgement_failed', 'hard_unsure'] : ['judgement_failed']
  }
}

/** A review is as hard as the work it looks at, but never takes the model kept for hard work. */
export function assignReview(tier: Tier, models: TierModels = DEFAULT_MODELS): Assignment {
  return { ...assignFromGuess(tier, models), tier, why: ['tier_of_reviewed'] }
}

export function assignSenior(model: Model = 'opus'): Assignment {
  return {
    agent: agentFor(model),
    model,
    effort: 'high',
    tier: null,
    review: false,
    why: ['senior_work']
  }
}

/** The same assignment on a model the plan named. */
export function onModel(assignment: Assignment, model: Model): Assignment {
  return { ...assignment, agent: agentFor(model), model, why: [...assignment.why, 'model_named'] }
}

/** After a failure: one tier up, and past the top tier one effort up. Never lower than before. */
export function raiseAssignment(
  before: Assignment,
  models: TierModels = DEFAULT_MODELS
): Assignment {
  const why = ['raised_after_failure']
  if (before.tier === null || before.tier === 'hard') {
    const effort = EFFORTS[EFFORTS.indexOf(before.effort) + 1] ?? before.effort
    return { ...before, effort, why }
  }
  const tier: Tier = before.tier === 'easy' ? 'normal' : 'hard'
  const floor = EFFORTS.indexOf(EFFORT_WITHOUT_JUDGEMENT[tier])
  const effort = EFFORTS[Math.max(EFFORTS.indexOf(before.effort), floor)] ?? before.effort
  const model = models[tier]
  return { ...before, agent: agentFor(model), model, effort, tier, why }
}
