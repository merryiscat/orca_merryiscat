import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'

const COMMAND = join(import.meta.dirname, '..', 'bin', 'sync-upstream')
const PASS = 'node -e "process.exit(0)"'
const FAIL = 'node -e "console.log(\'type error here\'); process.exit(3)"'

const root = mkdtempSync(join(tmpdir(), 'sync-upstream-'))
after(() => rmSync(root, { recursive: true, force: true }))
const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
  GIT_CONFIG_NOSYSTEM: '1',
  // Git itself refuses any remote that is not a folder here.
  GIT_ALLOW_PROTOCOL: 'file'
}
writeFileSync(
  env.GIT_CONFIG_GLOBAL,
  '[user]\n\tname = Test\n\temail = test@example.com\n[init]\n\tdefaultBranch = main\n'
)

let place = ''
let count = 0
const at = (...parts: string[]): string => join(place, ...parts)
const git = (folder: string, ...args: string[]): string =>
  execFileSync('git', ['-C', at(folder), ...args], { encoding: 'utf8', env, stdio: 'pipe' }).trim()
const commit = (folder: string, file: string, text: string): string => {
  writeFileSync(at(folder, file), text)
  git(folder, 'add', file)
  git(folder, 'commit', '-q', '-m', `${file}: ${text}`)
  return git(folder, 'rev-parse', 'HEAD')
}
const refs = (folder: string): Record<string, string> =>
  Object.fromEntries(
    git(folder, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads')
      .split('\n')
      .map((line) => line.split(' '))
  )
const personsFolder = (): unknown => ({
  head: git('mine', 'symbolic-ref', 'HEAD'),
  commit: git('mine', 'rev-parse', 'HEAD'),
  branch: git('mine', 'rev-parse', 'refs/heads/merryiscat'),
  status: git('mine', 'status', '--porcelain'),
  staged: git('mine', 'diff', '--cached'),
  unstaged: git('mine', 'diff')
})

// theirs = where upstream is written, upstream/origin = the remotes, mine = the person's folder.
beforeEach(() => {
  place = join(root, String(++count))
  mkdirSync(at('theirs'), { recursive: true })
  git('theirs', 'init', '-q')
  commit('theirs', 'shared.txt', 'first')
  git('.', 'clone', '-q', '--bare', 'theirs', 'upstream')
  git('theirs', 'remote', 'add', 'upstream', at('upstream'))
  git('.', 'clone', '-q', '--bare', 'upstream', 'origin')
  git('.', 'clone', '-q', at('origin'), 'mine')
  git('mine', 'remote', 'add', 'upstream', at('upstream'))
  git('mine', 'checkout', '-q', '-b', 'merryiscat')
  commit('mine', 'custom.txt', 'ours')
  git('mine', 'push', '-q', 'origin', 'merryiscat')
  writeFileSync(at('mine', 'custom.txt'), 'half done')
  writeFileSync(at('mine', 'staged.txt'), 'staged')
  git('mine', 'add', 'staged.txt')
})

const upstreamCommit = (file: string, text: string): string => {
  const hash = commit('theirs', file, text)
  git('theirs', 'push', '-q', 'upstream', 'main')
  return hash
}

const WORKTREE = 'home/sync/worktree'

function sync(check = PASS, worktree = at(WORKTREE)) {
  const before = { upstream: refs('upstream'), origin: refs('origin'), person: personsFolder() }
  const result = spawnSync(
    process.execPath,
    [COMMAND, '--repo', at('mine'), '--worktree', worktree, '--check', check, '--install', PASS],
    { encoding: 'utf8', env: { ...env, ORCA_CUSTOM_HOME: at('home') } }
  )
  assert.deepEqual(refs('upstream'), before.upstream)
  assert.deepEqual(personsFolder(), before.person)
  const origin = refs('origin')
  for (const [ref, old] of Object.entries(before.origin)) {
    git('origin', 'merge-base', '--is-ancestor', old, origin[ref] ?? 'missing')
  }
  return { exit: result.status, report: JSON.parse(result.stdout), before: before.origin, origin }
}

test('a conflict keeps merryiscat back until someone resolves it', () => {
  git('mine', 'stash', '-q')
  commit('mine', 'shared.txt', 'ours')
  git('mine', 'push', '-q', 'origin', 'merryiscat')
  const theirs = upstreamCommit('shared.txt', 'theirs')

  for (const attempt of ['first', 'again']) {
    const { exit, report, before, origin } = sync()
    assert.equal(exit, 0, attempt)
    assert.equal(report.status, 'conflict')
    assert.deepEqual(report.merge.conflicts, ['shared.txt'])
    assert.equal(origin['refs/heads/main'], theirs)
    assert.equal(origin['refs/heads/merryiscat'], before['refs/heads/merryiscat'])
    assert.equal(git(WORKTREE, 'rev-parse', 'MERGE_HEAD'), theirs)
  }

  const resolved = commit(WORKTREE, 'shared.txt', 'both')
  const { exit, origin } = sync()
  assert.equal(exit, 10)
  assert.equal(origin['refs/heads/merryiscat'], resolved)
})

test('a failing check keeps merryiscat back, and the merge waits for the next run', () => {
  const theirs = upstreamCommit('new.txt', 'new')
  const failed = sync(FAIL)
  assert.equal(failed.exit, 0)
  assert.equal(failed.report.status, 'checks_failed')
  assert.equal(failed.origin['refs/heads/main'], theirs)
  assert.equal(failed.origin['refs/heads/merryiscat'], failed.before['refs/heads/merryiscat'])
  const merge = git(WORKTREE, 'rev-parse', 'HEAD')

  const passed = sync()
  assert.equal(passed.exit, 10)
  assert.equal(passed.origin['refs/heads/merryiscat'], merge)
})

test('a check that edits files does not get its commit pushed', () => {
  upstreamCommit('new.txt', 'new')
  const { exit, before, origin } = sync(
    `node -e "require('node:fs').writeFileSync('shared.txt', 'edited')"`
  )
  assert.equal(exit, 0)
  assert.equal(origin['refs/heads/merryiscat'], before['refs/heads/merryiscat'])
})

test('nothing is pushed when the fork main or the local main has diverged', () => {
  upstreamCommit('new.txt', 'new')
  git('mine', 'stash', '-q')
  git('mine', 'checkout', '-q', 'main')
  commit('mine', 'stray.txt', 'local only')
  git('mine', 'checkout', '-q', 'merryiscat')
  const local = sync()
  assert.equal(local.exit, 0)
  assert.equal(local.report.status, 'main_diverged')
  assert.deepEqual(local.origin, local.before)

  git('mine', 'push', '-q', 'origin', 'main')
  git('mine', 'branch', '-q', '-D', 'main')
  const remote = sync()
  assert.equal(remote.exit, 0)
  assert.equal(remote.report.status, 'main_diverged')
  assert.deepEqual(remote.origin, remote.before)
})

test('unpushed commits in the worktree survive the fork branch moving on', () => {
  sync()
  const unpushed = commit(WORKTREE, 'fix.txt', 'by hand')
  git('.', 'clone', '-q', '-b', 'merryiscat', at('origin'), 'elsewhere')
  const pushed = commit('elsewhere', 'other.txt', 'from another folder')
  git('elsewhere', 'push', '-q', 'origin', 'merryiscat')
  upstreamCommit('new.txt', 'new')

  const { exit, origin } = sync()
  assert.equal(exit, 10)
  const head = origin['refs/heads/merryiscat'] ?? ''
  git('origin', 'merge-base', '--is-ancestor', unpushed, head)
  git('origin', 'merge-base', '--is-ancestor', pushed, head)
})

test('uncommitted work in the worktree is left alone', () => {
  sync()
  writeFileSync(at(WORKTREE, 'shared.txt'), 'in progress')
  const theirs = upstreamCommit('shared.txt', 'theirs')
  const { exit, report, before, origin } = sync()
  assert.equal(exit, 0)
  assert.equal(report.status, 'worktree_busy')
  assert.equal(origin['refs/heads/main'], theirs)
  assert.equal(origin['refs/heads/merryiscat'], before['refs/heads/merryiscat'])
  assert.equal(readFileSync(at(WORKTREE, 'shared.txt'), 'utf8'), 'in progress')
})

test("the person's folder is never used as the worktree, nor its checked-out main moved", () => {
  git('mine', 'stash', '-q')
  git('mine', 'checkout', '-q', 'main')
  writeFileSync(at('mine', 'shared.txt'), 'half done')
  upstreamCommit('shared.txt', 'theirs')

  assert.equal(sync(PASS, at('mine')).exit, 1)
  assert.equal(sync(PASS, at('mine', 'inner')).exit, 1)
  const { exit, origin } = sync()
  assert.equal(exit, 10)
  assert.equal(git('origin', 'show', `${origin['refs/heads/merryiscat']}:shared.txt`), 'theirs')
})

test('a live lock stops the run and a dead one does not', () => {
  const lock = at('home', 'sync', 'lock.1')
  mkdirSync(at('home', 'sync'), { recursive: true })
  const theirs = upstreamCommit('new.txt', 'new')

  writeFileSync(lock, `${process.pid}\n`)
  const held = sync()
  assert.equal(held.exit, 1)
  assert.deepEqual(held.origin, held.before)
  assert.equal(readFileSync(lock, 'utf8'), `${process.pid}\n`)

  const dead = spawnSync(process.execPath, ['-e', ''])
  writeFileSync(lock, `${dead.pid}\n`)
  const taken = sync()
  assert.equal(taken.exit, 10)
  assert.equal(taken.origin['refs/heads/main'], theirs)
  assert.equal(sync().exit, 10)
})

test('nothing reaches upstream when origin pushes there under another spelling', () => {
  upstreamCommit('new.txt', 'new')
  git('mine', 'remote', 'set-url', '--push', 'origin', `file://${at('upstream')}/`)
  assert.equal(sync().exit, 1)
})

test('nothing is pushed when origin pushes to a third repository', () => {
  upstreamCommit('new.txt', 'new')
  git('.', 'clone', '-q', '--bare', 'origin', 'third')
  git('mine', 'remote', 'set-url', '--push', 'origin', at('third'))
  const third = refs('third')
  const { exit, before, origin } = sync()
  assert.equal(exit, 1)
  assert.deepEqual(refs('third'), third)
  assert.deepEqual(origin, before)
})

test("a fetch mapping onto the person's checked-out branch stops the run", () => {
  upstreamCommit('new.txt', 'new')
  git('mine', 'config', 'remote.origin.fetch', 'refs/heads/merryiscat:refs/heads/merryiscat')
  const { exit, before, origin } = sync()
  assert.equal(exit, 1)
  assert.deepEqual(origin, before)
})

test('ignored files in the worktree are not overwritten by a merge', () => {
  sync()
  const exclude = git(WORKTREE, 'rev-parse', '--path-format=absolute', '--git-path', 'info/exclude')
  writeFileSync(exclude, '*.local\n')
  writeFileSync(at(WORKTREE, 'fork.local'), 'by hand')
  writeFileSync(at(WORKTREE, 'upstream.local'), 'by hand')

  git('.', 'clone', '-q', '-b', 'merryiscat', at('origin'), 'elsewhere')
  commit('elsewhere', 'fork.local', 'tracked')
  git('elsewhere', 'push', '-q', 'origin', 'merryiscat')
  assert.equal(sync().report.status, 'worktree_busy')
  assert.equal(readFileSync(at(WORKTREE, 'fork.local'), 'utf8'), 'by hand')

  rmSync(at(WORKTREE, 'fork.local'))
  upstreamCommit('upstream.local', 'tracked')
  const { report, before, origin } = sync()
  assert.equal(report.status, 'worktree_busy')
  assert.equal(readFileSync(at(WORKTREE, 'upstream.local'), 'utf8'), 'by hand')
  assert.equal(origin['refs/heads/merryiscat'], before['refs/heads/merryiscat'])
})

test("another task's detached worktree is refused, so its commits are not pushed", () => {
  git('mine', 'worktree', 'add', '-q', '--detach', at('other'), 'merryiscat')
  commit('other', 'other.txt', 'not for merryiscat')
  const { exit, before, origin } = sync(PASS, at('other'))
  assert.equal(exit, 1)
  assert.equal(origin['refs/heads/merryiscat'], before['refs/heads/merryiscat'])
})

test('nothing is pushed when HEAD moves during the checks', () => {
  upstreamCommit('new.txt', 'new')
  const { exit, report, before, origin } = sync('git commit -q --allow-empty -m moved')
  assert.equal(exit, 0)
  assert.equal(report.status, 'worktree_busy')
  assert.equal(origin['refs/heads/merryiscat'], before['refs/heads/merryiscat'])
})

test('a merge adding a name that cannot be checked is not pushed', () => {
  upstreamCommit('bad\uFFFDname.txt', 'new')
  const { exit, report, before, origin } = sync()
  assert.equal(exit, 0)
  assert.equal(report.status, 'worktree_busy')
  assert.equal(origin['refs/heads/merryiscat'], before['refs/heads/merryiscat'])
})
