import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { NotNowError, RefusedError } from '../errors.ts'
import { Fields } from '../input/read-input.ts'
import { parsePlan, type PlanTask } from '../plan/plan.ts'
import { isPassed, lastOf, readDecisions, workspacePath } from '../records/decisions.ts'
import { findOrchestra, saveOrchestra, type Orchestra } from '../records/orchestras.ts'
import { readReviews, reviewsOf } from '../records/reviews.ts'
import { callerTask } from '../run/caller.ts'
import { finishOrchestra } from '../run/finish-orchestra.ts'
import { recordResult, startTask } from '../run/start-task.ts'
import { startFinal, startReview } from './ask-review.ts'
import { finalReview } from './final-review.ts'
import { mergeChildren } from './merge-children.ts'
import { openPullRequest } from './open-pull-request.ts'
import { reviewTask } from './review-task.ts'
import { sendFindings } from './send-findings.ts'
import { MAIN_UNIT } from './unit-tasks.ts'

// Real git and a stand-in Orca that gives each worker its own terminal and keeps what it is sent.
const root = mkdtempSync(join(tmpdir(), 'orchestra-reviewer-'))
const workers = join(root, 'workers')
const mail = join(root, 'mail')
const calls = join(root, 'calls')
const fake = join(root, 'orca')
writeFileSync(
  fake,
  `#!/usr/bin/env node
const fs = require('node:fs'), { execFileSync } = require('node:child_process')
const args = process.argv.slice(2)
fs.appendFileSync(${JSON.stringify(calls)}, args[1] + '\\n')
const flag = (name) => args[args.indexOf(name) + 1]
const ok = (result) => console.log(JSON.stringify({ ok: true, result }))
const rows = JSON.parse(fs.readFileSync(${JSON.stringify(workers)}, 'utf8'))
const add = (row) => {
  const made = { ...row, dispatchId: 'ctx_' + rows.length }
  fs.writeFileSync(${JSON.stringify(workers)}, JSON.stringify([made, ...rows]))
  ok(made)
}
if (args[1] === 'task-create') { fs.copyFileSync(flag('--spec-file'), ${JSON.stringify(mail)}); ok({ taskId: 'task_' + rows.length }) }
else if (args[1] === 'worker-start') {
  let path = flag('--worktree').replace('path:', '')
  if (path === 'new-child') {
    const from = flag('--repo').replace('path:', '')
    path = from + '-' + flag('--name')
    execFileSync('git', ['-C', from, 'worktree', 'add', '-q', '-b', flag('--name'), path, flag('--base-branch')])
  }
  add({ taskId: flag('--task'), terminal: 'term_' + rows.length, workspace: 'repo::' + path, agent: flag('--agent'), model: flag('--model'), effort: flag('--effort') })
}
else if (args[1] === 'send') {
  fs.copyFileSync(flag('--body-file'), ${JSON.stringify(mail)})
  add(rows.find((row) => 'dispatch:' + row.dispatchId === flag('--to')))
}
else if (args[1] === 'worker-list') ok({ workers: rows })
// The pane of a worker is named after its first dispatch, and the conductor's is bound to the Run.
else if (args[1] === 'run-current') ok({ runId: process.env.ORCA_PANE_KEY === 'conductor' ? 'run_1' : null })
else if (args[1] === 'worker-show') ok({ dispatch: { assigneePaneKey: 'pane_' + flag('--dispatch') } })
else ok({})
`
)
chmodSync(fake, 0o755)
const identity = ['ORCA_TERMINAL_HANDLE', 'ORCA_AGENT_PANE', 'ORCA_PANE_KEY']
identity.forEach((name) => delete process.env[name])
process.env.ORCA_CLI_COMMAND = fake
process.env.ORCA_CUSTOM_ENV_FILE = join(root, 'missing.env')
process.env.GIT_CONFIG_GLOBAL = join(root, 'gitconfig')
writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[user]\n name = t\n email = t@t\n')
after(() => rmSync(root, { recursive: true, force: true }))

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()
const work = (id: string, guess: string): object => ({
  id,
  title: id,
  goal: '고친다',
  instructions: `${id}의 지시`,
  scope: [id],
  verify: '본다',
  after: [],
  guess
})
const verdict = (value: string, ...findings: string[]): Fields =>
  new Fields({ verdict: value, findings, evidence: '돌려 봄' }, ['verdict', 'findings', 'evidence'])

let round = 0
let id = ''
const now = (): Orchestra => findOrchestra(id)
const task = (name: string): PlanTask => now().plan.tasks.find((one) => one.id === name)!
const records = () => readDecisions(id)
const ruleOf = (name: string): string => {
  const rule = lastOf(records(), name, 'assign')?.rule
  return `${rule?.model} ${rule?.effort}`
}
function commit(name: string, text: string): void {
  const path = workspacePath(records(), name)!
  writeFileSync(join(path, name), text)
  git(path, 'add', '-A')
  git(path, 'commit', '-q', '-m', text)
}
/** Runs as the worker of this task, in the terminal Orca gave it. */
async function as<T>(name: string, act: (caller: string | null) => Promise<T>): Promise<T> {
  const rows: { dispatchId: string; terminal: string }[] = JSON.parse(readFileSync(workers, 'utf8'))
  const started = lastOf(records(), name, 'started')?.dispatch
  process.env.ORCA_TERMINAL_HANDLE = rows.find((row) => row.dispatchId === started)?.terminal
  const caller = await callerTask(now())
  delete process.env.ORCA_TERMINAL_HANDLE
  return act(caller)
}
const judge = (name: string, by: string, input: Fields) =>
  as(by, (caller) => reviewTask(now(), task(name), input, caller))

beforeEach(() => {
  round += 1
  writeFileSync(workers, '[]')
  writeFileSync(calls, '')
  process.env.ORCA_CUSTOM_HOME = join(root, `home-${round}`)
  const workspace = join(root, `app-${round}`)
  mkdirSync(workspace)
  git(workspace, 'init', '-q', '-b', 'topic')
  git(workspace, 'commit', '-q', '--allow-empty', '-m', 'first')
  const tasks = [work('a', 'easy'), { ...work('b', 'hard'), checks: ['test -e b'] }]
  const plan = parsePlan({ goal: '목적', criteria: ['사용자의 말'], checks: ['true'], tasks })
  id = `o-reviewer${round}`
  saveOrchestra({ v: 1, id, at: '', run: 'run_1', workspace, plan })
})

test('only the reviewer asked for it can judge a task, once, and the commit it was asked about', async () => {
  for (const name of ['a', 'b']) {
    await startTask(now(), task(name))
    commit(name, 'one')
    await startReview(now(), task(name), null)
  }
  assert.deepEqual([ruleOf('a-review'), ruleOf('b-review')], ['sonnet low', 'fable high'])
  await assert.rejects(judge('a', 'a', verdict('pass')), RefusedError)
  await assert.rejects(judge('a', 'b-review', verdict('pass')), RefusedError)
  commit('a', 'two')
  await assert.rejects(judge('a', 'a-review', verdict('pass')), NotNowError)
  assert.equal(readReviews(id).length, 0)
  await judge('b', 'b-review', verdict('pass'))
  await assert.rejects(judge('b', 'b-review', verdict('fix', '늦은 지적')), NotNowError)
  assert.deepEqual([isPassed(records(), 'a'), isPassed(records(), 'b')], [false, true])
  const [review] = reviewsOf(readReviews(id), 'review')
  assert.deepEqual([review?.by, review?.checks[0]?.ok], ['b-review', true])
})

test('findings reach the worker once as recorded, and the same reviewer looks again', async () => {
  await startTask(now(), task('a'))
  commit('a', 'one')
  await startReview(now(), task('a'), null)
  await judge('a', 'a-review', verdict('fix', '빈 값에서 멈춘다'))
  await assert.rejects(startReview(now(), task('a'), null), /send-findings first/)
  await sendFindings(now(), 'a')
  assert.match(readFileSync(mail, 'utf8'), /- 빈 값에서 멈춘다/)
  await assert.rejects(sendFindings(now(), 'a'), NotNowError)
  // The worker argues and changes nothing: that is for the conductor to settle.
  await assert.rejects(
    startReview(now(), task('a'), null),
    /nothing changed since a-review said fix/
  )
  commit('a', 'two')
  await startReview(now(), task('a'), null)
  assert.match(readFileSync(mail, 'utf8'), /## 앞 지적\n- 빈 값에서 멈춘다/)
  await judge('a', 'a-review', verdict('pass'))
  assert.equal(now().plan.tasks.length, 3)
  assert.ok(isPassed(records(), 'a') && isPassed(records(), 'a-review'))
})

test('one final review at the highest tier decides, and its findings go to the tasks it names', async () => {
  for (const name of ['a', 'b']) {
    await startTask(now(), task(name))
    commit(name, 'one')
    await reviewTask(now(), task(name), verdict('pass'))
  }
  const conclude = (by: string, input: Fields) =>
    as(by, (caller) => finalReview(now(), MAIN_UNIT, input, caller))
  const words = new Fields({ title: '제목', body: '내용' }, ['title', 'body'])
  await mergeChildren(now())
  await startFinal(now(), MAIN_UNIT, null)
  assert.equal(ruleOf('final-review'), 'fable high')
  await assert.rejects(conclude('b', verdict('pass')), RefusedError)
  await assert.rejects(conclude('final-review', verdict('fix', '이름 없는 지적')), /begins with/)
  await conclude('final-review', verdict('fix', 'b: 어긋난다'))
  await assert.rejects(openPullRequest(now(), MAIN_UNIT, words), /did not pass/)
  await sendFindings(now(), MAIN_UNIT)
  assert.deepEqual([isPassed(records(), 'a'), isPassed(records(), 'b')], [true, false])
  commit('b', 'two')
  await reviewTask(now(), task('b'), verdict('pass'))
  await mergeChildren(now())
  await startFinal(now(), MAIN_UNIT, null)
  await conclude('final-review', verdict('pass'))
  // Past the verdict: what stops it now is that there is nowhere to push to.
  await assert.rejects(openPullRequest(now(), MAIN_UNIT, words), /git remote/)
})

test('work raised a tier is judged by a reviewer of that tier, no longer by the one before', async () => {
  await startTask(now(), task('a'))
  commit('a', 'one')
  await startReview(now(), task('a'), null)
  recordResult(now(), 'a', 'failed', '막힘')
  await startTask(now(), task('a'))
  commit('a', 'two')
  await startReview(now(), task('a'), null)
  assert.deepEqual([ruleOf('a-review'), ruleOf('a-review-2')], ['sonnet low', 'opus medium'])
  await assert.rejects(judge('a', 'a-review', verdict('pass')), RefusedError)
  await judge('a', 'a-review-2', verdict('pass'))
  assert.ok(isPassed(records(), 'a'))
})

test('a verdict the conductor got ahead of changes nothing, and the end does not wait for it', async () => {
  for (const name of ['a', 'b']) {
    await startTask(now(), task(name))
    commit(name, 'one')
    await startReview(now(), task(name), null)
  }
  const posing = new Fields({ verdict: 'pass', evidence: '봄', by: 'a-review' }, [
    'verdict',
    'evidence',
    'by'
  ])
  await assert.rejects(reviewTask(now(), task('a'), posing), /by cannot be a-review/)
  await reviewTask(now(), task('a'), verdict('fix', '빈 값에서 멈춘다'))
  // Its worker has not committed anything yet, so the commit alone would still match.
  await assert.rejects(judge('a', 'a-review', verdict('pass')), /judged or taken up again/)
  assert.equal(isPassed(records(), 'a'), false)
  const report = new Fields({ summary: '끝', checked: ['봄'] }, ['summary', 'checked', 'left'])
  await reviewTask(now(), task('b'), verdict('pass'))
  await assert.rejects(finishOrchestra(now(), report), /not finished: a;/)
  commit('a', 'two')
  await reviewTask(now(), task('a'), verdict('pass'))
  await assert.rejects(judge('b', 'b-review', verdict('fix', '늦은 지적')), NotNowError)
  await finishOrchestra(now(), report)
  assert.ok(isPassed(records(), 'a') && isPassed(records(), 'b'))
})

test('a worker with a stale handle is not taken for the conductor, who is known at once', async () => {
  for (const name of ['a', 'b']) {
    await startTask(now(), task(name))
  }
  const callerIn = async (pane: string): Promise<[string | null, number]> => {
    writeFileSync(calls, '')
    process.env.ORCA_TERMINAL_HANDLE = 'term_replaced'
    process.env.ORCA_PANE_KEY = pane
    try {
      const caller = await callerTask(now())
      return [caller, readFileSync(calls, 'utf8').split('worker-show').length - 1]
    } finally {
      identity.forEach((name) => delete process.env[name])
    }
  }
  const pane = `pane_${lastOf(records(), 'a', 'started')?.dispatch}`
  assert.equal((await callerIn(pane))[0], 'a')
  assert.deepEqual(await callerIn('conductor'), [null, 0])
})
