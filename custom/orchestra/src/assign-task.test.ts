import assert from 'node:assert/strict'
import { createServer, type RequestListener } from 'node:http'
import { test } from 'node:test'
import { assignTask, type AssignDecision, type AssignRequest } from './assign-task.ts'
import { resolveEndpoint } from './judge/jev-settings.ts'
import { raiseAssignment } from './rules/assignment.ts'

const KEY = 'fake-key-for-tests'
const request: AssignRequest = { kind: 'work', summary: { goal: '문구를 고친다' }, guess: 'normal' }
const score = { type: 'score', probabilities: { 0: 1, 1: 0, 2: 0 } }
const reply = {
  model: 'jev-1.16.0',
  answers: {
    difficulty: score,
    effort: score,
    needs_investigation: { noul: 0 },
    irreversible: { noul: 0 },
    verifiable: { noul: 1 }
  }
}

async function against(
  handler: RequestListener,
  input = request
): Promise<{ decision: AssignDecision; bodies: string[] }> {
  const bodies: string[] = []
  const server = createServer(async (req, res) => {
    bodies.push((await req.toArray()).join(''))
    handler(req, res)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const url = `http://127.0.0.1:${address.port}`
  try {
    const endpoint = { url, key: KEY, model: 'jev-1.16.0' }
    return { decision: await assignTask(input, { ok: true, endpoint }, 400), bodies }
  } finally {
    server.closeAllConnections()
    server.close()
  }
}
const json =
  (value: unknown): RequestListener =>
  (_req, res) =>
    void res.end(JSON.stringify(value))

test('one request carries five fixed questions', async () => {
  const first = await against(json(reply))
  const second = await against(json(reply), { ...request, summary: { goal: '다른 일을 한다' } })
  assert.equal(first.bodies.length, 1)
  const [a, b] = [JSON.parse(first.bodies[0]!), JSON.parse(second.bodies[0]!)]
  assert.equal(Object.keys(a.questions).length, 5)
  assert.deepEqual(a.questions, b.questions)
  assert.equal(first.decision.rule.model, 'sonnet')
})

test('every kind of failure falls back to the guess and never reads as "no"', async () => {
  const { verifiable: _, ...missingOne } = reply.answers
  const failures: [string, RequestListener][] = [
    ['http', (_req, res) => void res.writeHead(500).end()],
    ['http', (_req, res) => void res.writeHead(403).end()],
    ['network', (req) => void req.socket.destroy()],
    ['network', (_req, res) => void res.writeHead(302, { location: 'https://example.com' }).end()],
    ['timeout', () => {}],
    ['bad_answer', (_req, res) => void res.end('')],
    ['bad_answer', json({ ...reply, answers: missingOne })],
    ['bad_answer', json({ ...reply, answers: { ...reply.answers, irreversible: { noul: 1.2 } } })]
  ]
  for (const [reason, handler] of failures) {
    const { decision } = await against(handler)
    assert.ok(decision.judge && !decision.judge.ok)
    assert.equal(decision.judge.reason, reason)
    assert.equal(`${decision.rule.model} ${decision.rule.effort}`, 'opus medium')
    assert.equal('irreversible' in decision.judge, false)
    assert.doesNotMatch(JSON.stringify(decision), new RegExp(KEY))
  }
})

test('without a judgement work guessed hard starts on Opus and reaches Fable only by failing', async () => {
  const settings = { ok: false, reason: 'settings', detail: '' } as const
  for (const kind of ['work', 'integrate'] as const) {
    const { rule } = await assignTask({ ...request, kind, guess: 'hard' }, settings)
    assert.equal(`${rule.tier} ${rule.model} ${rule.effort}`, 'normal opus high')
    const raised = raiseAssignment(rule)
    assert.equal(`${raised.tier} ${raised.model} ${raised.effort}`, 'hard fable high')
  }
  const review = { ...request, kind: 'review', guess: 'hard', followsGuess: true } as const
  const { rule } = await assignTask(review, settings)
  assert.equal(`${rule.tier} ${rule.model} ${rule.effort}`, 'hard opus high')
})

test('another model version in the reply is visible in the decision', async () => {
  const { decision } = await against(json({ ...reply, model: 'jev-1.17.0' }))
  assert.ok(decision.judge?.ok)
  assert.equal(decision.judge.versionMatches, false)
})

test('a secret in the summary sends nothing', async () => {
  const summary = { goal: '비밀번호는 hunter2024x 로 바꾼다' }
  const { decision, bodies } = await against(json(reply), { ...request, summary })
  assert.equal(bodies.length, 0)
  assert.equal(decision.rule.model, 'opus')
})

test('review and judging skip Jev and run senior at high', async () => {
  for (const kind of ['review', 'judge'] as const) {
    const { decision, bodies } = await against(json(reply), { ...request, kind })
    assert.equal(bodies.length, 0)
    assert.equal(`${decision.rule.model} ${decision.rule.effort}`, 'opus high')
    assert.equal(decision.rule.tier, null)
  }
})

test('integration is graded like other work, on the model the plan named if any', async () => {
  const input = { ...request, kind: 'integrate' } as const
  const { decision, bodies } = await against(json(reply), input)
  assert.equal(bodies.length, 1)
  assert.equal(`${decision.rule.tier} ${decision.rule.model}`, 'easy sonnet')
  const named = await against(json(reply), { ...input, seniorModel: 'fable' })
  assert.equal(`${named.decision.rule.tier} ${named.decision.rule.model}`, 'easy fable')
})

test('a key is only paired with the host that issued it', () => {
  const env = { TYPESAFE_API_KEY: 'ts-key', JEV_MODEL: 'jev-1.16.0' }
  const at = (JEV_API_URL: string, more = {}) => resolveEndpoint({ ...env, ...more, JEV_API_URL })
  for (const url of [
    'https://openrouter.ai/api/v1/decisions',
    'https://example.com/v1',
    'http://api.typesafe.ai/v1/systemone',
    'https://api.typesafe.ai@example.com/',
    'https://api.typesafe.ai.example.com/'
  ]) {
    const result = at(url)
    assert.equal(result.ok, false, url)
    assert.doesNotMatch(JSON.stringify(result), /ts-key/)
  }
  const direct = at('https://api.typesafe.ai/v1/systemone')
  assert.ok(direct.ok && direct.endpoint.key === 'ts-key')
  const spare = at('https://openrouter.ai/api/v1/decisions', { OPENROUTER_API_KEY: 'or-key' })
  assert.ok(spare.ok && spare.endpoint.key === 'or-key')
})
