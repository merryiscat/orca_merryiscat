import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { Fields } from '../input/read-input.ts'
import { parsePlan } from '../plan/plan.ts'
import { openAsks, readAsks } from '../records/answers.ts'
import type { Orchestra } from '../records/orchestras.ts'
import { blockAnswer } from './ask-person.ts'

const root = mkdtempSync(join(tmpdir(), 'orchestra-test-'))
const sent = join(root, 'sent')
const fake = join(root, 'orca')
writeFileSync(
  fake,
  `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
const flag = (name) => args[args.indexOf(name) + 1]
const mail = { to: flag('--to'), thread: flag('--thread-id'), body: fs.readFileSync(flag('--body-file'), 'utf8') }
fs.appendFileSync(${JSON.stringify(sent)}, JSON.stringify(mail) + '\\n')
console.log(JSON.stringify({ ok: true, result: {} }))
`
)
chmodSync(fake, 0o755)
process.env.ORCA_CLI_COMMAND = fake
process.env.ORCA_CUSTOM_HOME = join(root, 'home')
after(() => rmSync(root, { recursive: true, force: true }))

test('a blocked answer opens a question and keeps the worker from deciding alone', async () => {
  const plan = parsePlan({
    goal: '목적',
    criteria: ['기준'],
    checks: ['true'],
    tasks: [
      {
        id: 'a',
        title: 'a',
        goal: '문구를 고친다',
        instructions: '고친다',
        scope: ['x'],
        verify: 'pnpm test',
        after: [],
        guess: 'normal'
      }
    ]
  })
  const orchestra: Orchestra = { v: 1, id: 'o-test', at: '', run: 'run_1', workspace: root, plan }
  const input = {
    message: 'msg_1',
    dispatch: 'ctx_1',
    question: '어느 쪽?',
    answer: '이쪽',
    why: '판정을 거치지 않은 답'
  }
  await blockAnswer(orchestra, 'a', new Fields(input, Object.keys(input)))
  assert.deepEqual(
    openAsks(readAsks('o-test')).map(({ message, recommend }) => [message, recommend]),
    [['msg_1', '이쪽']]
  )
  // The server refuses any other wording as an unjudged answer.
  assert.deepEqual(JSON.parse(readFileSync(sent, 'utf8')), {
    to: 'dispatch:ctx_1',
    thread: 'msg_1',
    body: '사용자에게 묻고 있다. 답이 오면 전한다. 그때까지 기다린다.'
  })
})
