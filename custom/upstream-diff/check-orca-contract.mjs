#!/usr/bin/env bun
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { COMMAND_SPECS } from '../../src/cli/specs/index.ts'

const root = fileURLToPath(new URL('../..', import.meta.url))
const read = (file) => readFileSync(`${root}/${file}`, 'utf8')
const tracked = (...paths) =>
  execFileSync('git', ['ls-files', ...paths], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  })
    .split('\n')
    .filter((file) => file && !/(^|[./])tests?[./]/.test(file))
const problems = []

// Every place that answers a worker's question, and the judged check it must run first.
const ANSWERS = { 'src/main/runtime/rpc/methods/orchestration/messaging/reply-method.ts': 3 }
const DEFINED_IN = 'src/main/runtime/orchestration/db/questions/question-threads.ts'
const count = (text, pattern) => text.match(pattern)?.length ?? 0
const answering = execFileSync('git', ['grep', '-l', 'answerQuestion(', '--', 'src/main'], {
  cwd: root,
  encoding: 'utf8'
})
  .split('\n')
  .filter((file) => file && !/[.-]test[.-]/.test(file) && file !== DEFINED_IN)
for (const file of new Set([...answering, ...Object.keys(ANSWERS)])) {
  const calls = count(read(file), /\banswerQuestion\(/g)
  if (calls !== (ANSWERS[file] ?? 0)) {
    problems.push(`${file}: 질문에 답하는 곳이 ${ANSWERS[file] ?? 0}곳에서 ${calls}곳이 됨`)
  }
}
const GUARDS = [
  [Object.keys(ANSWERS)[0], /await requireJudgedReply\(/g, 2],
  [
    'src/main/runtime/rpc/methods/orchestration/messaging/send-methods.ts',
    /await requireJudgedSend\(/g,
    1
  ]
]
for (const [file, pattern, expected] of GUARDS) {
  const found = count(read(file), pattern)
  if (found !== expected) {
    problems.push(`${file}: 답을 판정에 거는 곳이 ${expected}곳이어야 하는데 ${found}곳`)
  }
}

// A command is two or three words, so the longest known path is the one meant.
const flagsOf = new Map(COMMAND_SPECS.map((spec) => [spec.path.join(' '), spec.allowedFlags]))
function check(file, words, flags) {
  const name = [3, 2, 1].map((n) => words.slice(0, n).join(' ')).find((path) => flagsOf.has(path))
  if (!name) {
    problems.push(`${file}: 'orca ${words.slice(0, 3).join(' ')}' 명령이 없음`)
    return
  }
  for (const flag of flags.filter((one) => !flagsOf.get(name).includes(one))) {
    problems.push(`${file}: 'orca ${name}'에 --${flag}가 없음`)
  }
}
const strings = (text) => [...text.matchAll(/(['"])((?:--)?[a-z][a-z-]*)\1/g)].map((m) => m[2])
let calls = 0
for (const file of tracked('custom/orchestra/src/*.ts', 'custom/omapi/omapi/*.py')) {
  // Python passes the program first; both put the words before the first flag.
  for (const [, body] of read(file).matchAll(
    /(?:\borca\(\[|\b_orca\(|\["orca", )([\s\S]*?)(?:\]\)|\)\[|\],|\)\n)/g
  )) {
    const parts = strings(body)
    const words = parts.slice(0, parts.findIndex((p) => p.startsWith('--')) >>> 0)
    if (words.length > 1) {
      calls += 1
      check(
        file,
        words,
        parts.filter((p) => p.startsWith('--')).map((p) => p.slice(2))
      )
    }
  }
}
for (const problem of problems) {
  console.error(problem)
}
console.log(`오르카 명령 ${calls}곳과 답하는 길을 견줌, 어긋난 것 ${problems.length}개`)
process.exitCode = problems.length > 0 ? 1 : 0
