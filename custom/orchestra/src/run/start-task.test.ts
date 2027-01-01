import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { mergeChildren } from '../deliver/merge-children.ts'
import { parsePlan } from '../plan/plan.ts'
import { NotNowError } from '../errors.ts'
import { appendDecision, readDecisions } from '../records/decisions.ts'
import { findOrchestra, saveOrchestra, type Orchestra } from '../records/orchestras.ts'
import { RecordError } from '../records/record-files.ts'
import { recordResult, startTask } from './start-task.ts'

// A stand-in Orca executable: what matters here is what we ask of it and in which order.
const root = mkdtempSync(join(tmpdir(), 'orchestra-test-'))
const calls = join(root, 'calls')
const fake = join(root, 'orca')
const brief = join(root, 'brief')
writeFileSync(
  fake,
  `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(args) + '\\n')
const mode = process.env.FAKE_START
const ok = (result) => console.log(JSON.stringify({ ok: true, result }))
const flag = (name) => args[args.indexOf(name) + 1]
// Every workspace here is the conductor's own folder.
const place = () => (args.includes('--repo') ? flag('--repo') : flag('--worktree')).replace('path:', '')
if (args[1] === 'task-create') { fs.copyFileSync(flag('--spec-file'), ${JSON.stringify(brief)}); ok({ taskId: 'task_1' }) }
else if (args[1] === 'task-list') ok({ tasks: [{ id: 'task_1', status: mode === 'lost' ? 'dispatched' : 'ready' }] })
else if (args[1] === 'worker-show') ok({ projection: { provider: { model: 'full-name' } } })
else if (mode) { console.log(JSON.stringify({ ok: false, error: { code: mode } })); process.exit(1) }
else ok({ dispatchId: 'ctx_1', agent: flag('--agent'), model: flag('--model'), effort: flag('--effort'), workspace: 'repo::' + place() })
`
)
chmodSync(fake, 0o755)
process.env.ORCA_CLI_COMMAND = fake
process.env.ORCA_CUSTOM_ENV_FILE = join(root, 'missing.env')
after(() => rmSync(root, { recursive: true, force: true }))

const task = (id: string, scope: string, waits: string[] = []): object => ({
  id,
  title: id,
  goal: '문구를 고친다',
  instructions: '고친다',
  scope: [scope],
  verify: 'pnpm test',
  after: waits,
  guess: 'normal'
})
let orchestra: Orchestra
const started = (): string[][] =>
  readFileSync(calls, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line): string[] => JSON.parse(line))
    .filter((args) => args[1] === 'worker-start')
const kinds = (): string[] => readDecisions(orchestra.id).map(({ kind }) => kind)
const start = (index: number) => startTask(orchestra, orchestra.plan.tasks[index]!)

let round = 0
beforeEach(() => {
  round += 1
  delete process.env.FAKE_START
  writeFileSync(calls, '')
  const home = join(root, `home-${round}`)
  process.env.ORCA_CUSTOM_HOME = home
  const workspace = join(root, `repo-${round}`)
  mkdirSync(workspace)
  const git = (...args: string[]): void =>
    void execFileSync('git', [
      '-C',
      workspace,
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t',
      ...args
    ])
  git('init', '-q', '-b', 'topic')
  git('commit', '-q', '--allow-empty', '-m', 'first')
  const plan = parsePlan({
    goal: '목적',
    criteria: ['기준'],
    checks: ['true'],
    tasks: [task('a', 'x'), task('b', 'y', ['a'])]
  })
  orchestra = { v: 1, id: `o-test${round}`, at: '', run: 'run_1', workspace, plan }
  saveOrchestra(orchestra)
})

test('the decision is on disk before the worker, and links to what really ran', async () => {
  await start(0)
  const [assign, begun] = readDecisions(orchestra.id)
  assert.ok(assign?.kind === 'assign' && begun?.kind === 'started')
  assert.equal(begun.of, assign.id)
  assert.equal(assign.judge?.ok, false)
  assert.equal(
    `${begun.used.model} ${begun.used.effort} ${begun.used.providerModel}`,
    'opus medium full-name'
  )
  assert.equal(JSON.stringify(findOrchestra(orchestra.id)), JSON.stringify(orchestra))
})

test('no record, no worker', async () => {
  writeFileSync(join(root, 'plain-file'), '')
  process.env.ORCA_CUSTOM_HOME = join(root, 'plain-file')
  await assert.rejects(start(0), RecordError)
  assert.equal(started().length, 0)
})

test('a task waits for the ones before it and never starts twice', async () => {
  await assert.rejects(start(1), NotNowError)
  await start(0)
  await assert.rejects(start(0), NotNowError)
  recordResult(orchestra, 'a', 'rejected', null)
  await assert.rejects(start(1), NotNowError)
  recordResult(orchestra, 'a', 'succeeded', null)
  // Approved but not merged, so the next workspace would start without it.
  await assert.rejects(start(1), /b waits for: a/)
  appendDecision({
    kind: 'merged',
    orchestra: orchestra.id,
    tasks: ['a'],
    commit: 'c',
    checks: [],
    ok: true
  })
  await start(1)
  assert.equal(started().length, 2)
})

test('a failed start is repeated only when it surely left no worker', async () => {
  process.env.FAKE_START = 'refused'
  await assert.rejects(start(0))
  process.env.FAKE_START = 'lost'
  await assert.rejects(start(0))
  delete process.env.FAKE_START
  await assert.rejects(start(0), NotNowError)
  assert.equal(started().length, 2)
  assert.deepEqual(kinds(), ['assign', 'start_failed', 'assign', 'start_failed'])
})

test('a child workspace branches from the conductor and refuses to leave edits behind', async () => {
  const planOf = (...tasks: object[]) =>
    parsePlan({ goal: '목적', criteria: ['기준'], checks: ['true'], tasks })
  // The only task of its plan, so nothing else runs beside it.
  orchestra = { ...orchestra, plan: planOf(task('a', 'x')) }
  await start(0)
  const args = started()[0]!
  assert.equal(args[args.indexOf('--worktree') + 1], 'new-child')
  assert.equal(args[args.indexOf('--base-branch') + 1], 'topic')
  orchestra = { ...orchestra, plan: planOf(task('a', 'x'), task('b', 'y')) }
  writeFileSync(join(orchestra.workspace, 'left'), '')
  await assert.rejects(start(1), /commit first/)
  assert.equal(started().length, 1)
})

test('an approved child is merged though what waits for it failed, but not beside open work', async () => {
  const tasks = [task('a', 'a'), task('c', 'c'), task('b', 'b', ['a']), task('d', 'd', ['c'])]
  const plan = parsePlan({ goal: '목적', criteria: ['기준'], checks: ['true'], tasks })
  orchestra = { ...orchestra, plan }
  const end = (id: string, result: 'succeeded' | 'failed') =>
    recordResult(orchestra, id, result, null)
  const sendBack = (id: string) =>
    appendDecision({
      kind: 'follow_up',
      orchestra: orchestra.id,
      task: id,
      dispatch: 'ctx_2',
      before: 'ctx_1',
      why: 'review'
    })
  const merged = () =>
    readDecisions(orchestra.id).flatMap((one) => (one.kind === 'merged' ? [one.tasks] : []))
  await start(0)
  await start(1)
  end('a', 'succeeded')
  end('c', 'succeeded')
  await mergeChildren(orchestra)
  await start(2)
  await start(3)
  end('b', 'failed')
  end('d', 'failed')
  sendBack('a')
  sendBack('c')
  end('a', 'succeeded')
  await assert.rejects(mergeChildren(orchestra), /not approved yet: c$/)
  // Each now waits beside the other's failed follower, which can only go on once they are in.
  end('c', 'succeeded')
  await mergeChildren(orchestra)
  assert.deepEqual(merged(), [
    ['a', 'c'],
    ['a', 'c']
  ])
  await start(2)
  const head = execFileSync('git', ['-C', orchestra.workspace, 'rev-parse', 'HEAD'])
  assert.ok(readFileSync(brief, 'utf8').includes(`git merge ${head.toString().trim()}`))
})

test('work planned in a folder without git runs in that folder', async () => {
  const workspace = join(root, 'plain-folder')
  mkdirSync(workspace)
  orchestra = { ...orchestra, workspace }
  await start(0)
  const args = started()[0]!
  assert.equal(args[args.indexOf('--worktree') + 1], `path:${workspace}`)
  const [assign] = readDecisions(orchestra.id)
  assert.equal(assign?.kind === 'assign' && assign.where, 'current')
})

test('independent work sits under the conductor in Orca but is not recorded as its child', async () => {
  const plan = parsePlan({
    goal: '목적',
    criteria: ['기준'],
    checks: ['true'],
    tasks: [
      { ...task('a', 'x'), product: 'one' },
      { ...task('b', 'y'), product: 'two' },
      { ...task('c', 'z'), repo: 'name:other' }
    ]
  })
  orchestra = { ...orchestra, plan }
  await start(1)
  await start(2)
  const flag = (args: string[], name: string) => args[args.indexOf(name) + 1]
  const [own, other] = started()
  assert.equal(flag(own!, '--worktree'), 'new-child')
  assert.equal(flag(own!, '--base-branch'), 'topic')
  assert.equal(flag(other!, '--worktree'), 'new-top-level')
  assert.deepEqual(
    readDecisions(orchestra.id).flatMap((one) => (one.kind === 'assign' ? [one.where] : [])),
    ['new-top-level', 'new-top-level']
  )
})

test('a line cut short by a crash does not hide the others', () => {
  const entry = { orchestra: orchestra.id, task: 'a', of: 'd-1' }
  appendDecision({ kind: 'result', ...entry, result: 'failed', reason: null, seconds: 1 })
  const file = join(
    process.env.ORCA_CUSTOM_HOME!,
    'decisions',
    `${new Date().toISOString().slice(0, 7)}.jsonl`
  )
  writeFileSync(file, `${readFileSync(file, 'utf8')}{"kind":"res\n`)
  appendDecision({ kind: 'result', ...entry, result: 'succeeded', reason: null, seconds: 2 })
  assert.deepEqual(kinds(), ['result', 'result'])
})
