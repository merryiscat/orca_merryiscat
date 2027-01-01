import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { NotNowError, RefusedError, WorkFailedError } from '../errors.ts'
import { Fields } from '../input/read-input.ts'
import { parsePlan } from '../plan/plan.ts'
import { appendDecision, ofKind, readDecisions, workspacePath } from '../records/decisions.ts'
import { findOrchestra, saveOrchestra, type Orchestra } from '../records/orchestras.ts'
import { finishOrchestra } from '../run/finish-orchestra.ts'
import { dropTask, recordResult, startTask } from '../run/start-task.ts'
import { tidyOrchestra } from '../run/tidy-workers.ts'
import { finalReview, MAIN_UNIT } from './final-review.ts'
import { mergeChildren } from './merge-children.ts'
import { openPullRequest } from './open-pull-request.ts'
import { reviewTask } from './review-task.ts'

// Real git, a stand-in Orca that opens real worktrees, and a gh that only writes down its calls.
const root = mkdtempSync(join(tmpdir(), 'orchestra-deliver-'))
const calls = join(root, 'calls')
const workers = join(root, 'workers')
const agents = join(root, 'agents')
const terminals = join(root, 'terminals')
const shown = join(root, 'shown')
const places = join(root, 'places')
const pullRequest = join(root, 'pull-request')
const meanwhile = join(root, 'meanwhile')
const bin = join(root, 'bin')
mkdirSync(bin)
const program = (name: string, body: string): void => {
  writeFileSync(
    join(bin, name),
    `#!/usr/bin/env node
const fs = require('node:fs'), { execFileSync } = require('node:child_process')
const args = process.argv.slice(2)
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(['${name}', ...args]) + '\\n')
const flag = (name) => args[args.indexOf(name) + 1]
${body}`
  )
  chmodSync(join(bin, name), 0o755)
}
program(
  'orca',
  `const ok = (result) => console.log(JSON.stringify({ ok: true, result }))
const n = fs.readFileSync(${JSON.stringify(calls)}, 'utf8').split('\\n').length
const command = args[0] === 'orchestration' ? args[1] : args.slice(0, 2).join(' ')
// Like Orca's: each workspace keeps its own identity and the task it was made for.
const places = JSON.parse(fs.readFileSync(${JSON.stringify(places)}, 'utf8'))
const placeOf = (selector) => selector.startsWith('identity:')
  ? Object.keys(places).find((path) => 'identity:key-' + places[path].instanceId === selector)
  : selector.replace(/^(id:repo::|path:)/, '')
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
// A row that names no folder is listed everywhere.
const isListed = ({ at }) => !at || !args.includes('--worktree') || at === placeOf(flag('--worktree'))
const rows = () => fs.readFileSync(${JSON.stringify(workers)}, 'utf8').split('\\n').filter(Boolean).map((line) => JSON.parse(line))
const save = (known) => fs.writeFileSync(${JSON.stringify(workers)}, known.map((row) => JSON.stringify(row) + '\\n').join(''))
// A follow-up works on in the terminal of the one before it.
const firstOf = (id) => {
  const before = rows().find((row) => row.dispatchId === id)?.followUpOf
  return before ? firstOf(before) : id
}
const paneOf = (id) => read(${JSON.stringify(shown)})[id]?.dispatch?.assigneePaneKey ?? 'tab-' + firstOf(id) + ':leaf'
// Unless a test says otherwise, a worker that reported rests in its own terminal until it is closed.
const resting = () => rows().filter((row) => row.terminalState === 'reclaimable' && !read(${JSON.stringify(shown)})[row.dispatchId])
  .map((row) => ({ paneKey: paneOf(row.dispatchId), state: 'done', tabId: 'tab-' + firstOf(row.dispatchId), leafId: 'leaf', at: row.workspace.replace('repo::', '') }))
const fail = (code) => { console.log(JSON.stringify({ ok: false, error: { code, message: code } })); process.exit(1) }
if (command === 'task-create') ok({ taskId: 'task_' + n })
else if (command === 'worker-start') {
  let path = flag('--worktree').replace('path:', '')
  if (path === 'new-child') {
    const from = flag('--repo').replace('path:', '')
    path = from + '-' + flag('--name')
    execFileSync('git', ['-C', from, 'worktree', 'add', '-q', '-b', flag('--name'), path, flag('--base-branch')])
    places[path] = { instanceId: 'made-' + n, orchestrationProvenance: { taskId: flag('--task') }, createdAt: Date.now() }
    fs.writeFileSync(${JSON.stringify(places)}, JSON.stringify(places))
  }
  const worker = { dispatchId: 'ctx_' + n, taskId: flag('--task'), state: 'succeeded', terminalState: 'reclaimable', workspace: 'repo::' + path }
  fs.appendFileSync(${JSON.stringify(workers)}, JSON.stringify(worker) + '\\n')
  ok({ ...worker, agent: flag('--agent'), model: flag('--model'), effort: flag('--effort') })
}
else if (command === 'worker-list') {
  if (!fs.existsSync(${JSON.stringify(workers)})) process.exit(1)
  // Newest first.
  ok({ workers: rows().reverse() })
}
else if (command === 'worker-show') {
  const live = { terminal: {}, observation: { status: 'live', agentWait: null } }
  // One that handed its terminal on is shown it as its own for as long as the follow-up has it open.
  const later = rows().find((row) => row.followUpOf === flag('--dispatch'))
  const closed = later?.terminalState === 'released' && { terminal: null, observation: { status: 'identity_changed' } }
  const handed = later && { handedOnTo: later.dispatchId, ...closed }
  ok({ dispatch: { assigneePaneKey: paneOf(flag('--dispatch')) }, ...live, ...handed, ...read(${JSON.stringify(shown)})[flag('--dispatch')] })
}
else if (command === 'worker-release' && !rows().find((row) => row.dispatchId === flag('--dispatch')).terminalState) {
  const hadNone = read(${JSON.stringify(shown)})[flag('--dispatch')]?.observation.status === 'unattached'
  ok({ processAction: 'none', ...(hadNone ? { state: 'released' } : { state: 'retained', reason: 'ownership_transferred' }) })
}
else if (command === 'worker-release') {
  // Closes the agent whatever it is doing, and the tabs beside it, and no longer lists them.
  const [tab] = paneOf(flag('--dispatch')).split(':')
  const left = read(${JSON.stringify(agents)}).filter(({ paneKey }) => !paneKey?.startsWith(tab + ':'))
  fs.writeFileSync(${JSON.stringify(agents)}, JSON.stringify(left))
  const { terminals, ...more } = read(${JSON.stringify(terminals)})
  const open = terminals.filter(({ tabId }) => !tabId?.startsWith(tab))
  fs.writeFileSync(${JSON.stringify(terminals)}, JSON.stringify({ terminals: open, ...more }))
  save(rows().map((row) => row.dispatchId === flag('--dispatch') ? { ...row, terminalState: 'released' } : row))
  ok({ state: 'released', processAction: 'closed_agent_terminal' })
}
else if (command === 'agent list' && args.includes('--worktree') && !fs.existsSync(placeOf(flag('--worktree')) ?? '')) fail('selector_not_found')
else if (command === 'agent list') ok({ agents: [...read(${JSON.stringify(agents)}), ...resting()].filter(isListed) })
else if (command === 'terminal list') {
  const { terminals, ...more } = read(${JSON.stringify(terminals)})
  ok({ terminals: [...terminals, ...resting()].filter(isListed), ...more })
}
else if (command === 'send') {
  const known = rows()
  const before = known.find((row) => 'dispatch:' + row.dispatchId === flag('--to'))
  // Mail to a worker that reported is a follow-up: it takes the terminal, and the one before lists none.
  if (before && !args.includes('--thread-id')) {
    const handed = known.map((row) => row === before ? { ...row, terminalState: undefined } : row)
    save([...handed, { ...before, dispatchId: 'ctx_' + n, followUpOf: before.dispatchId }])
  }
  ok({ messageId: 'msg_' + n, dispatchId: 'ctx_' + n })
}
else if (command === 'worktree show') {
  const path = placeOf(flag('--worktree'))
  if (path?.includes('-far-') && !fs.existsSync(path)) fail('runtime_unavailable')
  if (!path || !fs.existsSync(path)) fail('selector_not_found')
  const place = places[path]
  ok({ worktree: { id: 'repo::' + path, baseRef: 'trunk', ...place, ...(place && { identity: { key: 'key-' + place.instanceId } }) } })
}
else if (command === 'worktree rm' && placeOf(flag('--worktree'))?.includes('-slow-')) ok({ removed: false, removing: true })
else if (command === 'worktree rm') {
  const path = placeOf(flag('--worktree'))
  // Deletes whatever it is told to, so only the orchestra's own checks protect the work.
  const git = (...more) => execFileSync('git', more, { encoding: 'utf8' }).trim()
  const branch = git('-C', path, 'branch', '--show-current')
  const repo = git('-C', path, 'rev-parse', '--git-common-dir')
  git('--git-dir', repo, 'worktree', 'remove', '--force', path)
  if (args.includes('--delete-branch')) git('--git-dir', repo, 'branch', '-D', branch)
  // Any worker not released before goes with it, and Orca no longer finds its terminal.
  const swept = rows().filter((row) => row.workspace === 'repo::' + path && row.terminalState !== 'released')
    .map((row) => [row.dispatchId, { terminal: null, observation: { status: 'missing' } }])
  fs.writeFileSync(${JSON.stringify(shown)}, JSON.stringify({ ...read(${JSON.stringify(shown)}), ...Object.fromEntries(swept) }))
  ok({ removed: true })
}
else ok({})`
)
program(
  'gh',
  `if (args[0] === 'api') console.log('me')
else if (args[1] === 'create') console.log('https://github.com/me/app/pull/1')
else if (args[1] === 'view') {
  eval(fs.readFileSync(${JSON.stringify(meanwhile)}, 'utf8'))
  console.log(fs.readFileSync(${JSON.stringify(pullRequest)}, 'utf8'))
}`
)
const saved = { path: process.env.PATH, global: process.env.GIT_CONFIG_GLOBAL }
process.env.PATH = `${bin}:${saved.path ?? ''}`
process.env.ORCA_CLI_COMMAND = join(bin, 'orca')
process.env.ORCA_CUSTOM_ENV_FILE = join(root, 'missing.env')
process.env.GIT_CONFIG_GLOBAL = join(root, 'gitconfig')
after(() => rmSync(root, { recursive: true, force: true }))

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()
const commit = (cwd: string, file: string, text: string): void => {
  writeFileSync(join(cwd, file), text)
  git(cwd, 'add', '-A')
  git(cwd, 'commit', '-q', '-m', file)
}
const called = (name: string): string[][] =>
  readFileSync(calls, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line): string[] => JSON.parse(line))
    .filter(([program, first, second]) => [program, `${first} ${second}`].includes(name))
const JUDGED = ['verdict', 'findings', 'evidence', 'by']
const verdict = (value: string, ...findings: string[]): Fields =>
  new Fields({ verdict: value, findings, evidence: '돌려 봄' }, JUDGED)
const final = (by: string, value = 'pass'): Fields => {
  const findings = value === 'pass' ? [] : ['고칠 것']
  return new Fields({ by, verdict: value, findings, evidence: '봄' }, JUDGED)
}
const words = new Fields({ title: '제목', body: '내용' }, ['title', 'body'])

let round = 0
let workspace = ''
let mine = ''
let theirs = ''
let orchestra: Orchestra
const task = (id: string) => orchestra.plan.tasks.find((one) => one.id === id)!
const child = (id: string): string => workspacePath(readDecisions(orchestra.id), id)!

const one = (id: string, scope: string): object => ({
  id,
  title: id,
  goal: '고친다',
  instructions: '고친다',
  scope: [scope],
  verify: '본다',
  after: [],
  guess: 'easy'
})

/** What Orca lists as the terminals of any workspace. */
const listing = (rows: object[], more: object = {}): string =>
  JSON.stringify({ terminals: rows, truncated: false, hostScope: { hostIds: ['local'] }, ...more })

beforeEach(() => {
  round += 1
  writeFileSync(calls, '')
  writeFileSync(workers, '')
  writeFileSync(agents, '[]')
  writeFileSync(terminals, listing([]))
  writeFileSync(shown, '{}')
  writeFileSync(places, '{}')
  writeFileSync(meanwhile, '')
  const base = join(root, `r${round}`)
  mkdirSync(base)
  process.env.ORCA_CUSTOM_HOME = join(base, 'home')
  writeFileSync(process.env.GIT_CONFIG_GLOBAL!, '[user]\n name = t\n email = t@t\n')
  // Local folders whose paths read like GitHub addresses, so nothing leaves the machine.
  mine = join(base, 'github.com', 'me', 'app')
  theirs = join(base, 'github.com', 'them', 'app')
  for (const path of [mine, theirs]) {
    execFileSync('git', ['init', '-q', '--bare', '-b', 'trunk', path])
  }
  workspace = join(base, 'app')
  execFileSync('git', ['init', '-q', '-b', 'trunk', workspace])
  commit(workspace, 'first', '')
  git(workspace, 'remote', 'add', 'origin', mine)
  git(workspace, 'push', '-q', 'origin', 'trunk')
  git(workspace, 'checkout', '-q', '-b', 'topic')
  const plan = parsePlan({
    goal: '목적',
    criteria: ['기준'],
    checks: ['test ! -e broken'],
    tasks: [
      { ...one('a', 'x'), checks: ['test -e x'] },
      { ...one('b', 'y'), scope: ['y', '안내.md'] },
      { ...one('look', 'z'), kind: 'review', scope: [], after: ['a', 'b'] }
    ]
  })
  orchestra = { v: 1, id: `o-deliver${round}`, at: '', run: 'run_1', workspace, plan }
  saveOrchestra(orchestra)
})

async function bothApproved(): Promise<void> {
  await startTask(orchestra, task('a'))
  await startTask(orchestra, task('b'))
  commit(child('a'), 'x', 'a')
  commit(child('b'), 'y', 'b')
  await reviewTask(orchestra, task('a'), verdict('pass'))
  await reviewTask(orchestra, task('b'), verdict('pass'))
}

async function bothFinals(): Promise<void> {
  await startTask(orchestra, task('look'))
  recordResult(orchestra, 'look', 'succeeded', null)
  await finalReview(orchestra, MAIN_UNIT, final('conductor'))
  await finalReview(orchestra, MAIN_UNIT, final('look'))
}

test('from two children to one pull request in my own repository', async () => {
  await startTask(orchestra, task('a'))
  await startTask(orchestra, task('b'))
  commit(child('a'), 'x', 'a')
  await reviewTask(orchestra, task('a'), verdict('pass'))
  await assert.rejects(mergeChildren(orchestra), /not approved yet: b/)
  assert.equal(existsSync(join(workspace, 'x')), false)
  commit(child('b'), '안내.md', 'b')
  await reviewTask(orchestra, task('b'), verdict('pass'))
  await mergeChildren(orchestra)
  assert.ok(existsSync(join(workspace, 'x')) && existsSync(join(workspace, '안내.md')))

  await assert.rejects(openPullRequest(orchestra, MAIN_UNIT, words), RefusedError)
  await bothFinals()
  const paths = [child('a'), child('b')]
  await openPullRequest(orchestra, MAIN_UNIT, words)
  const create = called('gh').find((args) => args[2] === 'create')
  assert.equal(create?.[create.indexOf('--repo') + 1], 'me/app')
  assert.equal(create?.[create.indexOf('--base') + 1], 'trunk')
  assert.equal(git(mine, 'rev-parse', 'topic'), git(workspace, 'rev-parse', 'HEAD'))
  // Only the end removes a workspace, as it closes the worker first.
  assert.deepEqual(paths.map(existsSync), [true, true])
  const { tidied } = await finishOrchestra(orchestra, report)
  assert.deepEqual([tidied.failed, tidied.kept], [[], []])
  assert.deepEqual(paths.map(existsSync), [false, false])
})

test('work that runs alone is merged from its own workspace before the next one starts', async () => {
  planFor(one('a', 'a'), { ...one('b', 'b'), after: ['a'] })
  for (const id of ['a', 'b']) {
    await startAndApprove(id)
    assert.equal(existsSync(join(workspace, id)), false)
    await mergeChildren(orchestra)
  }
  assert.ok(existsSync(join(child('b'), 'a')) && existsSync(join(workspace, 'b')))
})

test('a result whose checks fail is neither passed nor pushed, and keeps its workspaces', async () => {
  await bothApproved()
  commit(child('b'), 'y', 'b again')
  commit(workspace, 'broken', '')
  await assert.rejects(mergeChildren(orchestra), WorkFailedError)
  await assert.rejects(finalReview(orchestra, MAIN_UNIT, final('conductor')), NotNowError)
  await assert.rejects(openPullRequest(orchestra, MAIN_UNIT, words), NotNowError)
  assert.equal(called('gh').length, 0)
  assert.equal(git(mine, 'branch', '--list', 'topic'), '')
  assert.ok(existsSync(child('a')))
})

test('approval covers one commit: anything after it needs checks and reviews again', async () => {
  await bothApproved()
  await mergeChildren(orchestra)
  await bothFinals()
  commit(workspace, 'late', '')
  await assert.rejects(openPullRequest(orchestra, MAIN_UNIT, words), RefusedError)
  assert.equal(called('gh').length, 0)
})

test('nothing is sent to the original repository or to a base branch', async () => {
  await bothApproved()
  await mergeChildren(orchestra)
  await bothFinals()
  git(workspace, 'remote', 'add', 'upstream', theirs)
  git(workspace, 'remote', 'set-url', '--push', 'origin', theirs)
  await assert.rejects(openPullRequest(orchestra, MAIN_UNIT, words), /them\/app is the original/)
  git(workspace, 'remote', 'set-url', '--push', 'origin', mine)
  git(workspace, 'branch', '-m', 'trunk', 'old')
  git(workspace, 'branch', '-m', 'topic', 'trunk')
  await assert.rejects(openPullRequest(orchestra, MAIN_UNIT, words), /not pushed straight/)
  assert.equal(git(theirs, 'branch', '--list'), '')
  assert.equal(called('gh').filter((args) => args[1] === 'pr').length, 0)
})

test('a conflict stops with both sides intact and goes on once resolved', async () => {
  await bothApproved()
  commit(workspace, 'y', 'mine')
  await assert.rejects(mergeChildren(orchestra), /b conflicts in: y/)
  await assert.rejects(mergeChildren(orchestra), NotNowError)
  commit(workspace, 'y', 'both')
  await mergeChildren(orchestra)
  assert.equal(readFileSync(join(workspace, 'y'), 'utf8'), 'both')
  assert.equal(git(workspace, 'log', '--merges', '--oneline').split('\n').length, 2)
})

test('failing checks and files outside the task outrank a "pass"', async () => {
  await startTask(orchestra, task('a'))
  await startTask(orchestra, task('b'))
  commit(child('a'), '\tx', '')
  assert.match(JSON.stringify(await reviewTask(orchestra, task('a'), verdict('pass'))), /: \\tx/)
  assert.equal(ofKind(readDecisions(orchestra.id), 'result').length, 0)
  assert.ok(called('orchestration send')[0])
  git(workspace, 'config', 'status.showUntrackedFiles', 'no')
  writeFileSync(join(child('b'), 'y'), 'not committed')
  await assert.rejects(reviewTask(orchestra, task('b'), verdict('pass')), NotNowError)
})

test('a retry takes over the same workspace one tier up', async () => {
  await startTask(orchestra, task('a'))
  const before = child('a')
  recordResult(orchestra, 'a', 'failed', '막힘')
  await startTask(orchestra, task('a'))
  const assigns = ofKind(readDecisions(orchestra.id), 'assign')
  assert.deepEqual(
    assigns.map(({ rule, attempt }) => `${attempt} ${rule.model}`),
    ['1 sonnet', '2 opus']
  )
  assert.equal(assigns[1]?.prev, assigns[0]?.id)
  assert.equal(child('a'), before)
  recordResult(orchestra, 'a', 'failed', 'limit')
  await startTask(orchestra, task('a'))
  assert.equal(ofKind(readDecisions(orchestra.id), 'assign').at(-1)?.rule.model, 'opus')
})

const report = new Fields({ summary: '끝', checked: ['봄'], left: '남음' }, [
  'summary',
  'checked',
  'left'
])
/** Which of these workspaces are still there, given where each was. */
const standing = (names: string[], paths: string[]): string[] =>
  names.filter((_, i) => existsSync(paths[i]!))
const head = (cwd: string): string => git(cwd, 'rev-parse', 'HEAD')
const only = (names: string[]): Orchestra => ({
  ...orchestra,
  plan: { ...orchestra.plan, tasks: orchestra.plan.tasks.filter(({ id }) => names.includes(id)) }
})
function planFor(...tasks: object[]): void {
  orchestra.plan = parsePlan({ goal: '목적', criteria: ['기준'], checks: ['true'], tasks })
}
async function approve(id: string, text = id): Promise<void> {
  commit(child(id), id, text)
  await reviewTask(orchestra, task(id), verdict('pass'))
}
async function startAndApprove(...names: string[]): Promise<void> {
  for (const id of names) {
    await startTask(orchestra, task(id))
    await approve(id)
  }
}

/** Git alone puts another checkout, made at another time, at the same path and approved commit. */
function remake(id: string, minutes: number): void {
  const at = head(child(id))
  const elsewhere = `${child(id)}-elsewhere`
  process.env.GIT_COMMITTER_DATE = new Date(Date.now() + minutes * 60_000).toISOString()
  git(workspace, 'worktree', 'add', '-q', '-b', `other-${id}`, elsewhere, at)
  delete process.env.GIT_COMMITTER_DATE
  git(workspace, 'worktree', 'remove', child(id))
  git(workspace, 'worktree', 'move', elsewhere, child(id))
}
/** Orca makes another workspace at the same path. */
function replace(id: string, provenance: object): void {
  const known: Record<string, object> = JSON.parse(readFileSync(places, 'utf8'))
  known[child(id)] = { ...known[child(id)], orchestrationProvenance: undefined, ...provenance }
  writeFileSync(places, JSON.stringify(known))
}

test('the end removes only what it made, exactly as approved and recorded as merged', async () => {
  const earlier = join(root, `r${round}`, 'earlier')
  git(workspace, 'worktree', 'add', '-q', '-b', 'earlier', earlier)
  const merged = ['merged', 'ahead', 'later', 'edited', 'hidden', 'skipped', 'detached']
  merged.push('replaced', 'retaken', 'remade', 'moved', 'unlogged')
  merged.push('merging', 'stashed', 'rebasing', 'picking')
  planFor(...[...merged, 'unrecorded'].map((id) => one(id, id)), {
    ...one('there', 'there'),
    workspace: `path:${earlier}`
  })
  const names = [...merged, 'unrecorded', 'there']
  await startAndApprove(...names)
  await mergeChildren(only(merged))
  const record = { orchestra: orchestra.id, tasks: ['there'], commit: head(earlier) }
  appendDecision({ kind: 'merged', ...record, checks: [], ok: true })
  const paths = names.map(child)
  // Where the conductor's folder stands now proves nothing either way.
  git(workspace, 'checkout', '-q', '-b', 'aside', 'trunk')
  git(workspace, 'merge', '-q', head(child('unrecorded')))

  commit(child('ahead'), 'more', '')
  await approve('later', 'again')
  writeFileSync(join(child('edited'), 'new'), 'not committed')
  git(workspace, 'config', 'status.showUntrackedFiles', 'no')
  git(child('hidden'), 'update-index', '--assume-unchanged', 'hidden')
  writeFileSync(join(child('hidden'), 'hidden'), 'not committed')
  git(child('skipped'), 'update-index', '--skip-worktree', 'skipped')
  writeFileSync(join(child('skipped'), 'skipped'), 'not committed')
  git(child('detached'), 'checkout', '-q', '--detach')
  replace('replaced', {})
  replace('retaken', { orchestrationProvenance: { taskId: 'task_other' } })
  remake('remade', 1)
  remake('moved', -1)
  git(child('unlogged'), 'reflog', 'expire', '--expire=now', 'HEAD')
  const merge = ['merge', '-q', '--autostash', '--no-commit', '-s', 'ours', head(child('merged'))]
  git(child('merging'), ...merge)
  writeFileSync(join(child('stashed'), 'stashed'), 'not committed')
  git(child('stashed'), ...merge)
  // What git set aside can outlive the merge.
  rmSync(join(git(child('stashed'), 'rev-parse', '--absolute-git-dir'), 'MERGE_HEAD'))
  writeFileSync(join(child('rebasing'), 'rebasing'), 'not committed')
  const cutOff = ['-c', 'sequence.editor=kill -9 $PPID; :', 'rebase', '-i', '--autostash', 'HEAD~1']
  assert.throws(() => git(child('rebasing'), ...cutOff))
  assert.throws(() => git(child('picking'), 'cherry-pick', 'HEAD'))
  for (const id of ['merging', 'stashed', 'rebasing', 'picking']) {
    assert.equal(git(child(id), 'status', '--porcelain'), '', id)
  }

  await finishOrchestra(orchestra, report)
  assert.deepEqual(standing(names, paths), names.slice(1))
  assert.ok(existsSync(workspace))
})

test('work given up loses its workspace but not its branch, an attempt once another is picked', async () => {
  const models = ['sonnet', 'opus', 'fable', 'gpt-6.3-astra']
  planFor(...['a', 'b'].map((id) => ({ ...one(id, id), tryWith: models })), one('lone', 'l'))
  orchestra.id = `o-givenup${round}`
  saveOrchestra(orchestra)
  const names = ['a-1', 'a-2', 'a-3', 'a-4', 'b-1', 'b-2', 'lone']
  for (const id of names) {
    await startTask(orchestra, task(id))
    commit(child(id), id.slice(0, 1), id)
  }
  await reviewTask(orchestra, task('a-1'), verdict('pass'))
  const failed = ['a-2', 'b-1', 'a-4', 'lone']
  failed.forEach((id) => recordResult(orchestra, id, 'failed', '막힘'))
  failed.slice(2).forEach((id) => dropTask(orchestra, id, '필요 없음'))
  appendDecision({ kind: 'picked', orchestra: orchestra.id, task: 'a-1', reason: '나음' })
  // As every command reads it: without the tasks that were dropped.
  orchestra = findOrchestra(orchestra.id)
  await mergeChildren(orchestra)
  writeFileSync(join(child('a-3'), 'new'), 'not committed')
  const paths = names.map(child)
  const kept = ['a-2', 'a-4', 'lone'].map((id) => [
    git(child(id), 'branch', '--show-current'),
    head(child(id))
  ])
  await finishOrchestra(orchestra, report)
  assert.deepEqual(standing(names, paths), ['a-3', 'b-1', 'b-2'])
  kept.forEach(([branch, tip]) => assert.equal(git(workspace, 'rev-parse', branch!), tip))
})

test('separate work stays until its pull request is merged and nobody touches it meanwhile', async () => {
  planFor(one('a', 'x'), { ...one('solo', 'solo'), product: 'other' })
  await startAndApprove('solo')
  const solo = child('solo')
  const approved = head(solo)
  const url = 'https://github.com/me/app/pull/1'
  const { id } = orchestra
  appendDecision({ kind: 'pr', orchestra: id, unit: 'solo', url, repo: 'me/app', commit: approved })
  await assert.rejects(tidyOrchestra(orchestra), NotNowError)
  await finishOrchestra(orchestra, report)

  const tidyWhile = async (state: string, headRefOid: string, event = ''): Promise<boolean> => {
    writeFileSync(pullRequest, JSON.stringify({ state, headRefOid }))
    writeFileSync(meanwhile, event)
    await tidyOrchestra(orchestra)
    return existsSync(solo)
  }
  assert.ok(await tidyWhile('OPEN', approved))
  assert.ok(await tidyWhile('MERGED', head(workspace)))
  // Every agent of ours is closed by now, so even one at rest is someone else's.
  const opened = `fs.writeFileSync(${JSON.stringify(agents)}, '[{"state":"done"}]')`
  assert.ok(await tidyWhile('MERGED', approved, opened))
  writeFileSync(agents, '[]')
  // Only the terminals show an agent without Orca's hooks, and only when all of them are listed.
  for (const seen of [
    listing([{ connected: true, verdict: 'live' }]),
    listing([{ connected: false, verdict: 'unverifiable' }]),
    // What is left to see of an agent the person put to sleep in the middle of its work.
    listing([{ connected: false, verdict: 'exited' }]),
    listing([], { truncated: true }),
    listing([], { hostScope: { hostIds: [] } })
  ]) {
    writeFileSync(terminals, listing([]))
    const open = `fs.writeFileSync(${JSON.stringify(terminals)}, ${JSON.stringify(seen)})`
    assert.ok(await tidyWhile('MERGED', approved, open), seen)
  }
  writeFileSync(terminals, listing([]))
  const known = readFileSync(places, 'utf8')
  const swapped = JSON.stringify(known.replace('"made-', '"other-'))
  const swap = `fs.writeFileSync(${JSON.stringify(places)}, ${swapped})`
  assert.ok(await tidyWhile('MERGED', approved, swap))
  writeFileSync(places, known)
  // An agent opens while git is still being asked for the last time.
  program('git-asked', opened)
  const watch = ['-C', solo, 'config', 'core.fsmonitor', join(bin, 'git-asked')]
  assert.ok(await tidyWhile('MERGED', approved, `execFileSync('git', ${JSON.stringify(watch)})`))
  git(solo, 'config', '--unset', 'core.fsmonitor')
  writeFileSync(agents, '[]')
  const late = ['-C', solo, 'commit', '-q', '--allow-empty', '-m', 'late']
  assert.ok(await tidyWhile('MERGED', approved, `execFileSync('git', ${JSON.stringify(late)})`))
  git(solo, 'reset', '-q', '--hard', approved)
  const again = { task: 'solo', dispatch: 'ctx_again', before: 'ctx_before', why: 'change' }
  appendDecision({ kind: 'follow_up', orchestra: id, ...again })
  assert.ok(await tidyWhile('MERGED', approved))
  await reviewTask(orchestra, task('solo'), verdict('pass'))
  assert.equal(await tidyWhile('MERGED', approved), false)
})

/** What was asked of Orca to close, as `<command> <task>`. */
function closings(): string[] {
  const records = readDecisions(orchestra.id)
  const begun = [...ofKind(records, 'started'), ...ofKind(records, 'follow_up')]
  return ['worker-stop', 'worker-release'].flatMap((command) =>
    called(`orchestration ${command}`).map((args) => {
      const dispatch = args[args.indexOf('--dispatch') + 1]
      return `${command} ${begun.find((one) => one.dispatch === dispatch)?.task ?? dispatch}`
    })
  )
}

test('no worker Orca does not call over is stopped, whether its task passed or not', async () => {
  planFor(...['passed', 'working', 'reported'].map((id) => one(id, id)))
  await startAndApprove('passed')
  await mergeChildren(only(['passed']))
  await startTask(orchestra, task('working'))
  await startTask(orchestra, task('reported'))
  const rows = readFileSync(workers, 'utf8')
  const [passed = '', working = '', reported = ''] = rows.split('\n')
  const atWork = (row: string): string => row.replace('"succeeded"', '"ready"')
  writeFileSync(workers, [atWork(passed), atWork(working), reported].join('\n'))
  await finishOrchestra(orchestra, report)
  assert.deepEqual(closings(), ['worker-release reported'])
  assert.deepEqual([existsSync(child('passed')), existsSync(child('working'))], [true, true])

  writeFileSync(calls, '')
  writeFileSync(workers, [passed, working].join('\n'))
  await tidyOrchestra(orchestra)
  assert.deepEqual(closings(), ['worker-release working', 'worker-release passed'])
  assert.deepEqual([existsSync(child('passed')), existsSync(child('working'))], [false, true])
})

test('a worker Orca calls over is closed only while its agent rests and nothing else is open', async () => {
  // Sent back once each. Only the last one's follow-up still has the terminal open.
  const handed = ['handed', 'changed']
  const followed = [...handed, 'followed']
  const resting = ['rests', 'started', 'chatted', ...followed, 'unstarted']
  const busy = ['works', 'asks', 'unread', 'chats', 'hidden', 'asleep', 'lost']
  busy.push('served', 'helped', 'joined', 'unfound', 'unlisted')
  const names = [...resting, ...busy]
  const reviews = ['look', 'ponders']
  const review = { kind: 'review', scope: [] }
  planFor(
    ...names.map((id) => one(id, id)),
    ...reviews.map((id) => ({ ...one(id, id), ...review }))
  )
  for (const id of names) {
    await startTask(orchestra, task(id))
    if (followed.includes(id)) {
      commit(child(id), id, 'first')
      await reviewTask(orchestra, task(id), verdict('fix', '고칠 것'))
    }
    await approve(id)
  }
  await mergeChildren(only(names))
  for (const id of reviews) {
    await startTask(orchestra, task(id))
    recordResult(orchestra, id, 'succeeded', null)
  }
  const paths = names.map(child)

  const tabs = new Map(
    ofKind(readDecisions(orchestra.id), 'started').map((r) => [r.task, `tab-${r.dispatch}`])
  )
  const agentOf = (id: string, state: string, more: object = {}): object => ({
    paneKey: `${tabs.get(id)}:leaf`,
    state,
    at: names.includes(id) ? child(id) : workspace,
    ...more
  })
  const terminalOf = (id: string, tabId = tabs.get(id)): object => ({
    tabId,
    leafId: 'leaf',
    at: names.includes(id) ? child(id) : workspace
  })
  const live = { terminal: {}, observation: { status: 'live', agentWait: null } }
  const missing = { terminal: null, observation: { status: 'missing' } }
  const chat = (id: string): object => ({
    dispatch: { assigneePaneKey: `structured-agent-session-${id}:minted` },
    terminal: null,
    observation: { status: 'live' }
  })
  const listedChat = (id: string): object => ({ paneKey: `structured-agent-session-${id}:listed` })
  const setupOf = (id: string): string => `${tabs.get(id)}-setup`
  const withTab = (role: string, tabId: string): object => {
    const tab = { kind: 'terminal', role, tabId, leafId: 'leaf' }
    return { ...live, worker: { effects: [{ kind: 'setup' }, tab] } }
  }
  const show = (views: Record<string, object>): void => {
    const byDispatch = Object.entries(views).map(([id, view]) => [tabs.get(id)!.slice(4), view])
    writeFileSync(shown, JSON.stringify(Object.fromEntries(byDispatch)))
  }
  show({
    // Nothing is set for the one whose follow-up is open: Orca shows it that terminal, as its own.
    ...Object.fromEntries(
      [...names, ...reviews].filter((id) => id !== 'followed').map((id) => [id, live])
    ),
    started: withTab('setup', setupOf('started')),
    joined: withTab('setup', setupOf('joined')),
    served: withTab('configured_tab', 'elsewhere'),
    // Its turn is done, but its screen shows a menu, or Orca could not read the screen.
    asks: { terminal: {}, observation: { status: 'live', agentWait: { source: 'prompt-text' } } },
    unread: { terminal: {}, observation: { status: 'live' } },
    // Put to sleep once done, so it has no screen to ask on.
    look: { terminal: {}, observation: { status: 'exited' } },
    chatted: chat('chatted'),
    chats: chat('chats'),
    asleep: { terminal: {}, observation: { status: 'exited' } },
    // Orca says the same of a terminal that ended and of one it could not read.
    unfound: missing,
    unlisted: missing,
    // What it says of a worker whose follow-up had the terminal and is closed.
    handed: missing,
    changed: { terminal: null, observation: { status: 'identity_changed' } },
    unstarted: { terminal: null, observation: { status: 'unattached' } },
    lost: { terminal: null, observation: { status: 'unverifiable' } }
  })
  writeFileSync(
    agents,
    JSON.stringify([
      ...['rests', 'started', 'asks', 'unread', 'served', 'helped', 'joined', 'look'].map((id) =>
        agentOf(id, 'done')
      ),
      agentOf('unfound', 'done'),
      agentOf('works', 'working'),
      agentOf('ponders', 'waiting'),
      // An agent the worker started, still at it in a terminal Orca would close along.
      agentOf('helped', 'working', { paneKey: 'elsewhere:leaf' }),
      agentOf('joined', 'working', { paneKey: `${setupOf('joined')}:leaf` }),
      agentOf('chatted', 'done', listedChat('chatted')),
      agentOf('chats', 'working', listedChat('chats'))
    ])
  )
  writeFileSync(
    terminals,
    listing([
      ...['rests', 'started', 'joined', 'works', 'asks', 'unread', 'hidden', 'asleep'].map((id) =>
        terminalOf(id)
      ),
      ...['started', 'joined'].map((id) => terminalOf(id, setupOf(id))),
      terminalOf('served'),
      terminalOf('served', 'elsewhere'),
      // Others always work beside the conductor.
      terminalOf('look'),
      terminalOf('look', 'elsewhere')
    ])
  )
  const rowOf = (id: string, change: object, of = 'dispatchId'): void => {
    const known = readFileSync(workers, 'utf8').split('\n').filter(Boolean)
    const rows = known.map((line): Record<string, unknown> => JSON.parse(line))
    const changed = rows.map((row) =>
      `tab-${String(row[of])}` === tabs.get(id) ? { ...row, ...change } : row
    )
    writeFileSync(workers, changed.map((row) => JSON.stringify(row)).join('\n'))
  }
  for (const id of handed) {
    rowOf(id, { terminalState: 'released' }, 'followUpOf')
  }
  rowOf('unstarted', { terminalState: undefined })
  const { tidied } = await finishOrchestra(orchestra, report)
  // Newest first, as Orca lists them. One that handed its terminal on has nothing of its own to close.
  const closed = ['look', 'followed', 'chatted', 'started', 'rests']
  assert.deepEqual(tidied.stopped, closed)
  assert.deepEqual(standing(names, paths), busy)
  assert.deepEqual(
    tidied.failed.map((one) => one.task),
    ['ponders', ...busy.toReversed()]
  )
  // A release closes nothing for one that never had a terminal.
  assert.deepEqual(
    closings(),
    ['look', 'unstarted', ...closed.slice(1)].map((id) => `worker-release ${id}`)
  )

  // One comes to rest, one is still not found, and the others are closed by now.
  writeFileSync(calls, '')
  for (const id of busy.filter((one) => one !== 'asks' && one !== 'unfound')) {
    rowOf(id, { terminalState: 'released' })
  }
  show({ asks: live, unfound: missing })
  writeFileSync(agents, JSON.stringify([agentOf('asks', 'done')]))
  writeFileSync(terminals, listing([terminalOf('asks')]))
  await tidyOrchestra(orchestra)
  assert.deepEqual(standing(names, paths), ['unfound'])
})

test('a worker the records do not name is neither closed nor swept away', async () => {
  planFor(one('a', 'a'), one('b', 'b'))
  await startAndApprove('a', 'b')
  await mergeChildren(orchestra)
  const rerun = (id: string, dispatchId: string, path: string): void => {
    const taskId = ofKind(readDecisions(orchestra.id), 'assign').find(
      (r) => r.task === id
    )?.orcaTask
    const row = { dispatchId, taskId, state: 'ready', terminalState: 'retained' }
    appendFileSync(workers, `${JSON.stringify({ ...row, workspace: `repo::${path}` })}\n`)
  }
  rerun('a', 'ctx_elsewhere', workspace)
  rerun('b', 'ctx_inside', child('b'))
  await finishOrchestra(orchestra, report)
  assert.deepEqual(closings(), ['worker-release b', 'worker-release a'])
  assert.deepEqual([existsSync(child('a')), existsSync(child('b'))], [false, true])
})

test('the end tells what it did even when part of it fails', async () => {
  const names = ['gone', 'slow', 'stuck', 'far', 'lost']
  // Started twice each, and Orca finds the terminal of only one of the two workers.
  const retried = ['first-unfound', 'second-unfound']
  planFor(
    ...names.map((id) => one(id, id)),
    ...retried.map((id) => ({ ...one(id, id), kind: 'review', scope: [] }))
  )
  await startAndApprove(...names)
  await mergeChildren(only(names))
  for (const id of retried) {
    await startTask(orchestra, task(id))
    recordResult(orchestra, id, 'failed', '막힘')
    await startTask(orchestra, task(id))
    recordResult(orchestra, id, 'succeeded', null)
  }
  const unfound = retried.map((id, i) => {
    const started = ofKind(readDecisions(orchestra.id), 'started').filter((r) => r.task === id)
    return [started[i]!.dispatch, { terminal: null, observation: { status: 'missing' } }]
  })
  writeFileSync(shown, JSON.stringify(Object.fromEntries(unfound)))
  // Neither folder is here. Only of the second does Orca say that it knows no such workspace.
  for (const id of ['far', 'lost']) {
    git(workspace, 'worktree', 'remove', child(id))
  }
  git(workspace, 'worktree', 'lock', child('stuck'))
  const { tidied: first } = await finishOrchestra(orchestra, report)
  // What runs in the far one cannot be asked, so its agent is not closed either.
  assert.deepEqual(first.stopped, ['lost', 'stuck', 'slow', 'gone'])
  assert.deepEqual(
    first.failed.map((one) => one.task),
    [...retried.toReversed(), 'far']
  )
  // The other worker of each was closed all the same.
  assert.deepEqual(
    closings().filter((one) => /^worker-release .*unfound/.test(one)),
    retried.toReversed().map((id) => `worker-release ${id}`)
  )
  assert.deepEqual(
    first.removed.map((one) => one.workspace),
    [child('gone')]
  )
  assert.deepEqual(first.removing, [child('slow')])
  assert.deepEqual(
    first.kept.map((one) => one.workspace),
    [child('stuck'), child('far')]
  )
  assert.match(first.kept[1]!.why, /runtime_unavailable/)
  rmSync(workers)
  const { tidied: second } = await finishOrchestra(orchestra, report)
  assert.ok(second.error)
  assert.deepEqual(
    second.kept.map((one) => one.workspace),
    names.map(child)
  )
})

test('work begun after the report is not swept away before its first commit', async () => {
  await finishOrchestra(orchestra, report)
  await startTask(orchestra, task('a'))
  await tidyOrchestra(orchestra)
  assert.ok(existsSync(child('a')))
  assert.equal(called('orchestration worker-release').length, 0)
})

test('a workspace stays while an unfinished task needs it, started or not, whoever it was made for', async () => {
  const tasks = [one('a', 'a'), one('b', 'b')]
  planFor(...tasks)
  await startAndApprove('a', 'b')
  await mergeChildren(orchestra)
  writeFileSync(agents, '[{"state":"done"}]')
  await finishOrchestra(orchestra, report)
  writeFileSync(agents, '[]')
  const path = child('a')
  const planNext = (where: string): void =>
    planFor(...tasks, { ...one('next', 'next'), workspace: where, after: ['a'] })
  planNext(`path:${path}`)
  await tidyOrchestra(orchestra)
  assert.deepEqual([existsSync(path), existsSync(child('b'))], [true, false])
  await startTask(orchestra, task('next'))
  // A plan's name can stop leading there once the task has begun.
  planNext('name:renamed-since')
  await tidyOrchestra(orchestra)
  assert.ok(existsSync(path))
  recordResult(orchestra, 'next', 'failed', '막힘')
  dropTask(orchestra, 'next', '필요 없음')
  await tidyOrchestra(orchestra)
  assert.equal(existsSync(path), false)
})
