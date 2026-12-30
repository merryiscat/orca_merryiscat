import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assignFromJudgement, EFFORTS, TIERS, type Judgement } from './assignment.ts'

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
  assert.equal(pick({ difficulty: [0, 0.59, 0.41] }), 'fable low')
  assert.equal(pick({ difficulty: [0, 0.6, 0.4] }), 'opus low')
  assert.equal(pick({ difficulty: [0, 0.61, 0.39] }), 'opus low')
  assert.equal(pick({ difficulty: [0.41, 0.59, 0] }), 'opus low')
  assert.equal(pick({ effort: [0.84, 0.16, 0] }), 'sonnet medium')
  assert.equal(pick({ effort: [0.85, 0.15, 0] }), 'sonnet low')
  assert.equal(pick({ effort: [0, 0.59, 0.41] }), 'sonnet high')
  assert.equal(pick({ effort: [0, 0.6, 0.4] }), 'sonnet medium')
})

test('risk signals at, between and beyond 0.3 and 0.7', () => {
  for (const name of ['needsInvestigation', 'irreversible'] as const) {
    assert.equal(pick({ [name]: 0.29 }), 'sonnet low')
    assert.equal(pick({ [name]: 0.3 }), 'sonnet low')
    assert.equal(pick({ [name]: 0.5 }), 'sonnet medium')
    assert.equal(pick({ [name]: 0.7 }), 'fable low')
    assert.equal(pick({ [name]: 0.71 }), 'fable low')
  }
  assert.equal(pick({ verifiable: 0.29 }), 'sonnet medium review')
  assert.equal(pick({ verifiable: 0.3 }), 'sonnet medium review')
  assert.equal(pick({ verifiable: 0.5 }), 'sonnet medium')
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
