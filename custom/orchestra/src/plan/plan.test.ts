import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parsePlan, placementOf, PlanError } from './plan.ts'

const task = (id: string, scope: string[], more: object = {}): object => ({
  id,
  title: id,
  goal: '문구를 고친다',
  instructions: '고친다',
  scope,
  verify: 'pnpm test',
  after: [],
  guess: 'easy',
  ...more
})
const plan = (...tasks: object[]): object => ({
  goal: '목적',
  criteria: ['기준'],
  checks: ['true'],
  tasks
})
const problems = (value: unknown): string => {
  try {
    parsePlan(value)
    return ''
  } catch (error) {
    assert.ok(error instanceof PlanError)
    return error.message
  }
}

test('concurrent tasks may not claim the same file', () => {
  const clash = [
    [['src/a.ts'], ['src/a.ts']],
    [['src/a.ts'], ['./src//a.ts']],
    [['src'], ['src/deep/a.ts']],
    [['src/'], ['src/deep/a.ts']],
    [['src/**'], ['src/deep/a.ts']],
    [['src/*.ts'], ['src/a.ts']],
    [['src/**/*.test.ts'], ['src/deep']],
    [['src/*.ts'], ['src/*.md']],
    [['src\\a.ts'], ['src/a.ts']],
    [['src/A.ts'], ['src/a.ts']],
    [['.'], ['docs/a.md']]
  ] as const
  for (const [a, b] of clash) {
    assert.match(problems(plan(task('a', [...a]), task('b', [...b]))), /a and b would both edit/)
    assert.match(problems(plan(task('a', [...b]), task('b', [...a]))), /a and b would both edit/)
  }
  const apart = [
    [['src/a.ts'], ['src/b.ts']],
    [['src/a'], ['src/ab']],
    [['src/*.ts'], ['docs/a.md']]
  ] as const
  for (const [a, b] of apart) {
    assert.equal(problems(plan(task('a', [...a]), task('b', [...b]))), '')
  }
})

test('the same file is fine one after another, however far apart, or in another repository', () => {
  const chain = [
    task('a', ['x']),
    task('b', ['y'], { after: ['a'] }),
    task('c', ['x'], { after: ['b'] })
  ]
  assert.equal(problems(plan(...chain)), '')
  assert.equal(problems(plan(task('a', ['x']), task('b', ['x'], { repo: 'name:other' }))), '')
})

test('a plan with gaps names every gap', () => {
  assert.match(problems(plan(task('a', ['../x']))), /not a path inside/)
  assert.match(problems(plan(task('a', ['/etc/x']))), /not a path inside/)
  assert.match(problems(plan(task('a', []))), /scope is empty/)
  assert.match(problems(plan(task('a', ['x'], { after: ['z'] }))), /unknown task z/)
  assert.match(problems(plan(task('a', ['x']), task('a', ['y']))), /used twice/)
  const loop = [task('a', ['x'], { after: ['b'] }), task('b', ['y'], { after: ['a'] })]
  assert.match(problems(plan(...loop)), /waits for itself/)
  const bare = problems({ tasks: [{ id: 'a' }] })
  for (const name of ['goal', 'criteria', 'instructions', 'scope', 'verify', 'after', 'guess']) {
    assert.match(bare, new RegExp(name))
  }
})

test('a plan holding a secret is refused without repeating it', () => {
  const found = problems(plan(task('a', ['x'], { instructions: '비밀번호는 hunter2024x 로 쓴다' })))
  assert.match(found, /secret/)
  assert.doesNotMatch(found, /hunter2024x/)
})

test('whatever edits gets its own workspace, even when it runs alone', () => {
  const where = (...tasks: object[]): string[] => {
    const parsed = parsePlan(plan(...tasks))
    return parsed.tasks.map((item) => placementOf(parsed, item))
  }
  assert.deepEqual(where(task('a', ['x'])), ['new-child'])
  assert.deepEqual(where(task('a', ['x']), task('b', ['y'], { after: ['a'] })), [
    'new-child',
    'new-child'
  ])
  assert.deepEqual(where(task('a', ['x']), task('b', ['y'])), ['new-child', 'new-child'])
  const others = ['integrate', 'review', 'judge'].map((kind) =>
    task(kind, kind === 'integrate' ? ['y'] : [], { kind, after: ['a'] })
  )
  assert.deepEqual(where(task('a', ['x']), ...others), [
    'new-child',
    'new-child',
    'current',
    'current'
  ])
  assert.deepEqual(
    where(task('a', ['x'], { product: 'one' }), task('b', ['y'], { product: 'two', after: ['a'] })),
    ['new-child', 'new-top-level']
  )
})

test('only the words of the person can approve a deletion', () => {
  const approve = (approved: string) => plan({ ...task('a', ['x']), approved })
  const request = '정리해 줘.\n`node purge.js`로 옛 기록을\n비워 줘.'
  assert.throws(() => parsePlan(approve('옛 기록을 지워도 된다'), request), /not a sentence/)
  assert.throws(() => parsePlan(approve('정리해 줘.'), request), /does not name/)
  assert.throws(() => parsePlan(approve('옛 기록을 비워 줘.')), /not a sentence/)
  assert.doesNotThrow(() => parsePlan(approve('`node purge.js`로 옛 기록을 비워 줘.'), request))
})
