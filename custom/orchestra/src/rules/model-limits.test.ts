import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseSettings } from '../settings/orchestra-settings.ts'
import { assignSenior } from './assignment.ts'
import { readSpentLimits, withinLimits } from './model-limits.ts'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.parse('2027-01-02T00:00:00Z')
/** Half of the week has passed. */
const HALFWAY = NOW + 3.5 * DAY

const fableAt = (usedPercent: number, resetsAt: unknown = HALFWAY): object => ({
  rateLimits: { claude: { fableWeekly: { usedPercent, resetsAt } } }
})
const chosen = (accounts: unknown, pace?: unknown): string => {
  const limits = readSpentLimits(accounts, NOW, parseSettings({ pace }).pace)
  const { model, why } = withinLimits(assignSenior('fable'), limits)
  // A new conductor goes by this alone.
  assert.equal(limits.fable, model === 'opus')
  return [model, ...why.slice(1)].join(' ')
}

test('Fable used ahead of the week goes to Opus, and is told apart from a spent limit', () => {
  assert.equal(chosen(fableAt(60)), 'fable')
  assert.equal(chosen(fableAt(61)), 'opus fable_pace')
  assert.equal(chosen(fableAt(99)), 'opus fable_pace')
  assert.equal(chosen(fableAt(100)), 'opus fable_limit')
  assert.equal(chosen(fableAt(10, NOW + 7 * DAY)), 'fable')
  assert.equal(chosen(fableAt(11, NOW + 7 * DAY)), 'opus fable_pace')
})

test('without a readable reset time only a spent limit counts', () => {
  for (const resetsAt of [null, undefined, 'Mon 6:00 AM']) {
    const accounts = { rateLimits: { claude: { fableWeekly: { usedPercent: 99, resetsAt } } } }
    assert.equal(chosen(accounts), 'fable')
  }
  assert.equal(chosen(fableAt(100, null)), 'opus fable_limit')
  assert.equal(chosen(fableAt(99, NOW)), 'fable')
  assert.equal(chosen(null), 'fable')
})

test('the settings turn the pace off, widen it or delay it, but never the spent limit', () => {
  assert.equal(chosen(fableAt(99), { fable: false }), 'fable')
  assert.equal(chosen(fableAt(100), { fable: false }), 'opus fable_limit')
  assert.equal(chosen(fableAt(70), { margin: 20 }), 'fable')
  assert.equal(chosen(fableAt(71), { margin: 20 }), 'opus fable_pace')
  assert.equal(chosen(fableAt(51), { margin: 0 }), 'opus fable_pace')
  assert.equal(chosen(fableAt(99), { since: '2027-01-02T00:00:01Z' }), 'fable')
  assert.equal(chosen(fableAt(100), { since: '2027-01-02T00:00:01Z' }), 'opus fable_limit')
  assert.equal(chosen(fableAt(61), { since: '2027-01-02T00:00:00Z' }), 'opus fable_pace')
})

test('damaged pace settings fall back to on, with a margin of 10', () => {
  for (const pace of [null, false, 'off', { fable: 'no', margin: '50', since: 'soon' }]) {
    assert.deepEqual(parseSettings({ pace }).pace, { fable: true, margin: 10, since: null })
  }
  assert.equal(parseSettings({ pace: { margin: -5 } }).pace.margin, 10)
})
