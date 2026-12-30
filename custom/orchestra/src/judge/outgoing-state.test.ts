import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ForbiddenFieldError, prepareState, type Purpose } from './outgoing-state.ts'

const PURPOSES: [Purpose, string[]][] = [
  ['assignment', ['goal']],
  ['question', ['question']],
  ['agreement', ['answer_a', 'answer_b']],
  ['same_finding', ['finding_a', 'finding_b']]
]
const fill = (names: string[], text: string): Record<string, string> =>
  Object.fromEntries(names.map((name) => [name, text]))

const CODE = [
  '```ts\nleakMarker(1)\n```',
  '```\nleakMarker never closed',
  '~~~\nleakMarker\n~~~',
  'const leakMarker = 1',
  "const text = '로그인 leakMarker'",
  '    leakMarker += 2\n    print(total)',
  'if leakMarker > 3:\n    return total',
  '@@ -1,2 +1,2 @@\n-old leakMarker\n+new leakMarker',
  '- old(leakMarker);\n+ new(leakMarker);',
  '<div>leakMarker</div>',
  'items.map((x) => x.leakMarker)',
  'call(\n  leakMarker,\n  2\n);',
  'SELECT leakMarker FROM users',
  '여기 `leakMarker = 3` 을 본다',
  '줄바꿈이 다른 것\r\nlet leakMarker = 4;\r\n끝'
]

test('code never leaves, for every purpose', () => {
  for (const [purpose, names] of PURPOSES) {
    for (const code of CODE) {
      const result = prepareState(purpose, fill(names, `고칠 곳을 설명한다.\n\n${code}`))
      assert.ok(result.ok, code)
      assert.doesNotMatch(JSON.stringify(result.state), /leakMarker/, code)
      assert.match(JSON.stringify(result.state), /고칠 곳을 설명한다|여기|줄바꿈/)
    }
  }
})

// Built at run time so repository secret scanners do not flag this file.
const fake = (prefix: string, length: number): string =>
  prefix + 'aB3dE5fG7h'.repeat(9).slice(0, length)
const SECRETS = [
  `키는 ${fake('sk-', 40)} 이다`,
  fake('ghp_', 36),
  `비밀번호는 hunter2024x 로 한다`,
  'password: hunter2024x',
  'DB_PASSWORD=hunter2024x pnpm start',
  `Authorization: Bearer ${fake('', 24)}`,
  'postgres://app:hunter2024@db.example.com/main',
  `값 ${fake('', 40)}`,
  '```\napi_key = "hunter2024xyz"\n```'
]

test('a secret stops the whole request and is not echoed back', () => {
  for (const [purpose, names] of PURPOSES) {
    for (const secret of SECRETS) {
      const result = prepareState(purpose, fill(names, `설명한다. ${secret}`))
      assert.equal(result.ok, false, secret)
      assert.doesNotMatch(JSON.stringify(result), /hunter2024|aB3dE5fG7h/)
    }
  }
})

test('paths, a one-line command, names and lists stay as written', () => {
  const goal = [
    '`src/auth/messages.ts`의 refreshToken() 이름을 바꾼다',
    '- 토큰 만료 처리를 확인한다',
    '',
    '+ 메뉴의 아이콘은 그대로 둔다',
    '',
    '- 키보드 단축키는 그대로 둔다',
    'pnpm test src/auth/messages.test.ts --maxWorkers=2',
    'commit 45a00469bd541d78bc9093c9ff113fbb87de2856 부터'
  ].join('\n')
  const result = prepareState('assignment', { goal, scope: ['src/auth/messages.ts'] })
  assert.deepEqual(result, {
    ok: true,
    state: { goal, scope: ['src/auth/messages.ts'] },
    removed: 0
  })
})

test('a field the purpose does not own is refused', () => {
  for (const name of ['answer_a', 'finding_a', 'question', 'diff']) {
    assert.throws(() => prepareState('assignment', { goal: 'x', [name]: 'y' }), ForbiddenFieldError)
  }
})
