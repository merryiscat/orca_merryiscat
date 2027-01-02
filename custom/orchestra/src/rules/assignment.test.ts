import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assignFromJudgement, assignSenior, EFFORTS, TIERS, type Judgement } from './assignment.ts'
import { readSpentLimits, withinLimits } from './model-limits.ts'

const calm: Judgement = {
  difficulty: [1, 0, 0],
  effort: [1, 0, 0],
  needsInvestigation: 0,
  irreversible: 0,
  verifiable: 1
}
const pick = (change: Partial<Judgement>): string => {
  const { model, effort, review } = assignFromJudgement({ ...calm, ...change })
  return `${model} ${effort}${review ? ' review' : ''}`
}

test('each tier and effort answer maps to its own model and effort', () => {
  assert.equal(pick({}), 'sonnet low')
  assert.equal(pick({ difficulty: [0, 1, 0] }), 'opus low')
  assert.equal(pick({ difficulty: [0, 0, 1] }), 'fable low')
  assert.equal(pick({ difficulty: [0, 1, 0], effort: [0, 1, 0] }), 'opus medium')
  assert.equal(pick({ difficulty: [0, 1, 0], effort: [0, 0, 1] }), 'opus high')
})

test('an answer below its threshold moves to the higher of the top two', () => {
  assert.equal(pick({ difficulty: [0.84, 0.16, 0] }), 'opus low')
  assert.equal(pick({ difficulty: [0.85, 0.15, 0] }), 'sonnet low')
  assert.equal(pick({ difficulty: [0.86, 0.14, 0] }), 'sonnet low')
  assert.equal(pick({ difficulty: [0, 0.59, 0.41] }), 'opus medium')
  assert.equal(pick({ difficulty: [0, 0.31, 0.69] }), 'opus medium')
  assert.equal(pick({ difficulty: [0, 0.3, 0.7] }), 'fable low')
  assert.equal(pick({ difficulty: [0, 0.6, 0.4] }), 'opus low')
  assert.equal(pick({ difficulty: [0, 0.61, 0.39] }), 'opus low')
  assert.equal(pick({ difficulty: [0.41, 0.59, 0] }), 'opus low')
  assert.equal(pick({ effort: [0.84, 0.16, 0] }), 'sonnet medium')
  assert.equal(pick({ effort: [0.85, 0.15, 0] }), 'sonnet low')
  assert.equal(pick({ effort: [0, 0.59, 0.41] }), 'sonnet high')
  assert.equal(pick({ effort: [0, 0.6, 0.4] }), 'sonnet medium')
})

test('risk signals at, between and beyond 0.3 and 0.7', () => {
  for (const [name, hit] of [
    ['needsInvestigation', 'fable low'],
    ['irreversible', 'opus medium review']
  ] as const) {
    assert.equal(pick({ [name]: 0.29 }), 'sonnet low')
    assert.equal(pick({ [name]: 0.3 }), 'sonnet low')
    assert.equal(pick({ [name]: 0.31 }), 'sonnet medium')
    assert.equal(pick({ [name]: 0.69 }), 'sonnet medium')
    assert.equal(pick({ [name]: 0.7 }), hit)
    assert.equal(pick({ [name]: 0.71 }), hit)
  }
  // One step up however many fire, and doubt about hard work ends once it needs investigation.
  const doubtful = { difficulty: [0, 0.4, 0.6], irreversible: 0.9, verifiable: 0.5 } as const
  assert.equal(pick(doubtful), 'opus medium review')
  assert.deepEqual(assignFromJudgement({ ...calm, ...doubtful }).why, [
    'hard_unsure',
    'irreversible',
    'verifiable_unsure'
  ])
  assert.equal(pick({ difficulty: [0, 0.4, 0.6], needsInvestigation: 0.7 }), 'fable low')
  assert.equal(pick({ difficulty: [0, 1, 0], irreversible: 0.7 }), 'opus medium review')
  assert.equal(pick({ verifiable: 0.29 }), 'sonnet medium review')
  assert.equal(pick({ verifiable: 0.3 }), 'sonnet medium review')
  assert.equal(pick({ verifiable: 0.31 }), 'sonnet medium')
  assert.equal(pick({ verifiable: 0.69 }), 'sonnet medium')
  assert.equal(pick({ verifiable: 0.7 }), 'sonnet low')
  assert.equal(pick({ verifiable: 0.71 }), 'sonnet low')
})

test('signals never lower the first choice, and only they reach past high', () => {
  const answers = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1]
  ] as const
  const steps = Array.from({ length: 11 }, (_, i) => i / 10)
  for (const difficulty of answers) {
    for (const effort of answers) {
      const base = assignFromJudgement({ ...calm, difficulty, effort })
      assert.ok(EFFORTS.indexOf(base.effort) <= EFFORTS.indexOf('high'))
      for (const needsInvestigation of steps) {
        for (const irreversible of steps) {
          for (const verifiable of steps) {
            const next = assignFromJudgement({
              difficulty,
              effort,
              needsInvestigation,
              irreversible,
              verifiable
            })
            assert.ok(TIERS.indexOf(next.tier!) >= TIERS.indexOf(base.tier!))
            assert.ok(EFFORTS.indexOf(next.effort) >= EFFORTS.indexOf(base.effort))
          }
        }
      }
    }
  }
})

test('a spent limit hands work on, and only once it is really spent', () => {
  const later = Date.now() + 60_000
  const accounts = (fable: number, astra: number, resetsAt = later): object => ({
    rateLimits: {
      claude: { fableWeekly: { usedPercent: fable, resetsAt } },
      codex: { session: { usedPercent: astra, resetsAt }, weekly: null }
    }
  })
  const chosen = (from: 'fable' | 'gpt-6.3-astra', state: unknown): string => {
    const { agent, model, effort } = withinLimits(assignSenior(from), readSpentLimits(state))
    return `${agent} ${model} ${effort}`
  }
  assert.equal(chosen('fable', accounts(80, 0)), 'claude fable high')
  assert.equal(chosen('fable', accounts(99, 0)), 'claude fable high')
  assert.equal(chosen('fable', accounts(100, 0)), 'claude opus high')
  assert.equal(chosen('fable', accounts(100, 0, Date.now() - 1)), 'claude fable high')
  assert.equal(chosen('gpt-6.3-astra', accounts(0, 99)), 'codex gpt-6.3-astra high')
  assert.equal(chosen('gpt-6.3-astra', accounts(0, 100)), 'claude fable high')
  assert.equal(chosen('gpt-6.3-astra', accounts(100, 100)), 'claude opus high')
  assert.equal(chosen('fable', null), 'claude fable high')
})
