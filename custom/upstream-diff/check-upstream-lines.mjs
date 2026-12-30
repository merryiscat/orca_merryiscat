#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const LINE_LIMIT = 20
const NOT_COUNTED = [
  ':(exclude)custom',
  ':(exclude)*.md',
  ':(exclude)*.generated.*',
  ':(exclude)src/renderer/src/i18n/locales'
]
const root = fileURLToPath(new URL('../..', import.meta.url))
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })

function upstreamRef() {
  for (const ref of ['upstream/main', 'origin/main', 'main']) {
    try {
      git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`)
      return ref
    } catch {
      // Not every clone has every remote.
    }
  }
  throw new Error('upstream/main, origin/main, main 가운데 있는 것이 없음')
}

// Added files are ours, so only files that upstream also has are measured.
const base = git('merge-base', 'HEAD', process.argv[2] ?? upstreamRef()).trim()
const rows = git(
  'diff',
  '--numstat',
  '-z',
  '--no-renames',
  '--diff-filter=MD',
  base,
  '--',
  '.',
  ...NOT_COUNTED
)
  .split('\0')
  .filter(Boolean)
  .map((row) => {
    const [added, removed, file] = row.split('\t')
    // Git prints "-" for a binary file, which no line limit can allow.
    const lines = added === '-' ? Infinity : Math.max(Number(added), Number(removed))
    return { file, lines }
  })
const over = rows.filter((row) => row.lines > LINE_LIMIT)

for (const { file, lines } of over) {
  console.error(`${file}: ${lines}줄 (상한 ${LINE_LIMIT}줄)`)
}
console.log(
  `원본 파일 ${rows.length}개를 고쳤고 ${over.length}개가 상한을 넘음 (기준 ${base.slice(0, 11)})`
)
process.exitCode = over.length > 0 ? 1 : 0
