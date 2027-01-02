const REMOVED = '[코드 뺌]'

const FENCE = /^[ \t]*(`{3,}|~{3,})[^\n]*\n?[\s\S]*?(?:^[ \t]*\1[`~]*[ \t]*$|(?![\s\S]))/gm
const INLINE = /`([^`\n]+)`/g
const HANGUL = /[가-힣]/

const CODE_LINE = [
  /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:const|let|var|function|class|interface|type|enum|def|fn|func|struct|impl)\s+[\w$]+.*[=({:<]/,
  /^\s*(?:import|from)\s+.*(?:['"]|\bimport\b)/,
  /^\s*(?:return|throw|raise|yield|await)\b.*[;()]/,
  /^\s*(?:if|for|while|switch|elif|else|try|catch|except|with)\b.*[{:]\s*$/,
  /^\s*(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|CREATE|ALTER|DROP)\s.*\b(?:FROM|VALUES|SET|TABLE|WHERE|INDEX|COLUMN)\b/i,
  /[;{}]\s*$/,
  /=>|<\/[A-Za-z][\w.-]*>|\/>/,
  /^\s*[\w.$[\]'"]+\s+(?:[-+*/|&?]{0,2}=)\s*\S/,
  /^\s*[\w.$[\]]+=\S+\s*$/,
  /^\s*(?:await\s+)?[\w.$]+\([^)]+\)[;,]?\s*$/,
  /^\s*(?:\/\/|\/\*|\*\/|#include|@\w+\()/
]
const DIFF_LINE = /^(?:[-+]|@@|diff --git |index [0-9a-f]+\.\.)/
const DIFF_MARK = /^(?:@@|diff --git )/

function isCode(line: string): boolean {
  return CODE_LINE.some((regex) => regex.test(line))
}

function markDiffRuns(lines: string[], drop: boolean[]): void {
  for (let start = 0; start < lines.length; start += 1) {
    if (!DIFF_LINE.test(lines[start]!)) {
      continue
    }
    let end = start
    while (end + 1 < lines.length && /^(?:[-+ \t]|@@|diff |index )/.test(lines[end + 1]!)) {
      end += 1
    }
    const run = lines.slice(start, end + 1)
    // A markdown list uses one sign throughout; a diff mixes both, has a hunk header, or holds code.
    const mixed =
      run.some((line) => line.startsWith('+')) && run.some((line) => line.startsWith('-'))
    if (mixed || run.some((line) => DIFF_MARK.test(line) || isCode(line.slice(1)))) {
      drop.fill(true, start, end + 1)
    }
    start = end
  }
}

function markCodeBlocks(lines: string[], drop: boolean[]): void {
  for (let start = 0; start < lines.length; start += 1) {
    let end = start
    while (end < lines.length && lines[end]!.trim() !== '') {
      end += 1
    }
    const hasCode = lines.slice(start, end).some(isCode)
    for (let i = start; hasCode && i < end; i += 1) {
      const line = lines[i]!
      // Lines beside a statement are its arguments or body unless they read as Korean prose.
      drop[i] ||= isCode(line) || (!HANGUL.test(line) && /[(){}[\];=<>"',]|^\s{2,}/.test(line))
    }
    start = end
  }
}

/**
 * Kept: file paths, a one-line command, a bare function name.
 * Dropped: fenced blocks, diffs, statements, and inline code that holds an expression.
 */
export function removeCode(text: string): { text: string; removed: number } {
  let removed = 0
  const drop = (): string => {
    removed += 1
    return REMOVED
  }
  const unfenced = text.replaceAll('\r\n', '\n').replace(FENCE, drop)
  const inlined = unfenced.replace(INLINE, (whole, code: string) =>
    isCode(code) || /[;{}=]|\([^)]/.test(code) ? drop() : whole
  )

  const lines = inlined.split('\n')
  const dropped = lines.map(() => false)
  markDiffRuns(lines, dropped)
  markCodeBlocks(lines, dropped)
  const kept: string[] = []
  lines.forEach((line, i) => {
    if (!dropped[i]) {
      kept.push(line)
    } else if (!dropped[i - 1]) {
      kept.push(drop())
    }
  })
  return { text: kept.join('\n').trim(), removed }
}

export function isEmptyAfterRemoval(text: string): boolean {
  return text.replaceAll(REMOVED, '').trim() === ''
}
