import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { mergeChildren } from '../deliver/merge-children.ts'
import { parsePlan } from '../plan/plan.ts'
import { NotNowError } from '../errors.ts'
import { appendDecision, ofKind, readDecisions } from '../records/decisions.ts'
import { findOrchestra, saveOrchestra, saveRequest, type Orchestra } from '../records/orchestras.ts'
import { RecordError } from '../records/record-files.ts'
import { recordResult, startTask } from './start-task.ts'
import { handOver } from './steer-orchestra.ts'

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
else if (args[1] === 'inbox') ok({ messages: mode === 'asked' ? [{ id: 'msg_1' }, { id: 'msg_2', askerTold: 'unanswered' }] : [] })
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

test('after planning only a conductor on fable hands over, once, and not past a waiting worker', async () => {
  const opened = (): string[] =>
    readFileSync(calls, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line): string[] => JSON.parse(line))
      .filter((args) => args[1] === 'launch')
      .map((args) => args[args.indexOf('--model') + 1]!)
  const openedOn = (model: string): Orchestra => {
    const request = saveRequest(orchestra.workspace, '요청', model)
    return { ...orchestra, request }
  }
  await assert.rejects(handOver(openedOn('opus')), NotNowError)
  process.env.FAKE_START = 'asked'
  await assert.rejects(handOver(openedOn('fable')), /msg_1\)/)
  delete process.env.FAKE_START
  assert.deepEqual(opened(), [])
  // No record of the model: a chat a person opened, which hands over.
  await handOver(orchestra)
  await assert.rejects(handOver(openedOn('fable')), NotNowError)
  assert.deepEqual(opened(), ['opus'])
  // Named models are the way out of a spent limit, whatever was recorded.
  await handOver(openedOn('opus'), 'fable')
  assert.deepEqual(opened(), ['opus', 'fable'])
  assert.deepEqual(
    ofKind(readDecisions(orchestra.id), 'handover').map(({ model }) => model),
    ['opus', 'fable']
  )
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

const planFor = (...tasks: object[]): void => {
  const plan = parsePlan({ goal: '목적', criteria: ['기준'], checks: ['true'], tasks })
  orchestra = { ...orchestra, plan }
}
const end = (result: 'succeeded' | 'failed', ...ids: string[]): void =>
  ids.forEach((id) => recordResult(orchestra, id, result, null))
const sendBack = (...ids: string[]): void =>
  ids.forEach((task) => {
    const again = { task, dispatch: 'ctx_2', before: 'ctx_1', why: 'review' }
    appendDecision({ kind: 'follow_up', orchestra: orchestra.id, ...again })
  })
const merge = async (): Promise<string[]> => {
  await mergeChildren(orchestra)
  return ofKind(readDecisions(orchestra.id), 'merged').at(-1)!.tasks
}

test('mended work is merged though what waits for it failed, which then starts from it', async () => {
  planFor(task('a', 'a'), task('b', 'b', ['a']))
  await start(0)
  end('succeeded', 'a')
  await merge()
  await start(1)
  end('failed', 'b')
  // Nor does a new start of it that surely left no worker hold up the merge.
  process.env.FAKE_START = 'refused'
  await assert.rejects(start(1))
  delete process.env.FAKE_START
  assert.equal(kinds().at(-1), 'start_failed')
  sendBack('a')
  end('succeeded', 'a')
  await assert.rejects(start(1), /b waits for: a/)
  assert.deepEqual(await merge(), ['a'])
  await start(1)
  const head = execFileSync('git', ['-C', orchestra.workspace, 'rev-parse', 'HEAD'])
  assert.ok(readFileSync(brief, 'utf8').includes(`git merge ${head.toString().trim()}`))
})

test('a merge waits for whoever is at work, also for one that waits for what is merged', async () => {
  planFor(task('a', 'a'), task('c', 'c'), task('b', 'b', ['a']), task('d', 'd', ['c']))
  await start(0)
  await start(1)
  end('succeeded', 'a', 'c')
  await merge()
  await start(2)
  await start(3)
  end('failed', 'b')
  sendBack('a', 'c')
  end('succeeded', 'a')
  await assert.rejects(merge(), /not approved yet: c, d$/)
  end('succeeded', 'c')
  await assert.rejects(merge(), /not approved yet: d$/)
  end('failed', 'd')
  assert.deepEqual(await merge(), ['a', 'c'])
})

test('approved children are merged together, whichever of them failed work waits for', async () => {
  planFor(task('a', 'a'), task('c', 'c'), task('d', 'd', ['c']))
  await start(0)
  await start(1)
  end('succeeded', 'a', 'c')
  await merge()
  await start(2)
  end('failed', 'd')
  sendBack('a', 'c')
  end('succeeded', 'a', 'c')
  assert.deepEqual(await merge(), ['a', 'c'])
  await start(2)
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

test('a folder inside a git checkout branches like the checkout itself', async () => {
  const workspace = join(orchestra.workspace, 'inside')
  mkdirSync(workspace)
  orchestra = { ...orchestra, workspace }
  await start(0)
  const args = started()[0]!
  assert.equal(args[args.indexOf('--worktree') + 1], 'new-child')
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
