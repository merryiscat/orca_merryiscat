import { extname, matchesGlob } from 'node:path/posix'

const WILDCARD = /[*?[{]/

/** null when the entry is not a path inside the repository. */
export function normalizeScope(entry: string): string | null {
  const path = entry.trim().replaceAll('\\', '/')
  if (path === '' || path.startsWith('/') || /^[a-z]:/i.test(path) || path.includes('\n')) {
    return null
  }
  const parts = path.split('/').filter((part) => part !== '' && part !== '.')
  if (parts.includes('..')) {
    return null
  }
  // "dir/**" and "dir/*" claim the folder just as "dir" does.
  while (/^\*+$/.test(parts.at(-1) ?? '')) {
    parts.pop()
  }
  return parts.join('/')
}

function fixedPrefix(scope: string): string {
  const parts = scope.split('/')
  const wild = parts.findIndex((part) => WILDCARD.test(part))
  return wild === -1 ? scope : parts.slice(0, wild).join('/')
}

function contains(folder: string, path: string): boolean {
  return folder === '' || path === folder || path.startsWith(`${folder}/`)
}

/** Two patterns that cannot be told apart count as overlapping. */
function overlaps(a: string, b: string): boolean {
  // macOS and Windows checkouts treat names that differ only in case as one file.
  const [left, right] = [a.toLowerCase(), b.toLowerCase()]
  const [leftWild, rightWild] = [WILDCARD.test(left), WILDCARD.test(right)]
  if (leftWild !== rightWild) {
    const [pattern, path] = leftWild ? [left, right] : [right, left]
    const prefix = fixedPrefix(pattern)
    const isFolder = extname(path) === ''
    return (
      matchesGlob(path, pattern) || contains(path, prefix) || (isFolder && contains(prefix, path))
    )
  }
  const [x, y] = [fixedPrefix(left), fixedPrefix(right)]
  return contains(x, y) || contains(y, x)
}

export function sharedScopes(a: readonly string[], b: readonly string[]): string[] {
  const shared = a.flatMap((left) =>
    b
      .filter((right) => overlaps(left, right))
      .map((right) => (left === right ? left : `${left} ↔ ${right}`))
  )
  return [...new Set(shared)].map((path) => path || '(whole repository)')
}
