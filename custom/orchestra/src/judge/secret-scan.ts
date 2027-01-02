import shared from '../../../secret-patterns.json' with { type: 'json' }

const KNOWN = shared.patterns.map(({ name, pattern }) => ({ name, regex: new RegExp(pattern) }))

// Prose is looser than code, so an unquoted value after a secret-like name counts too.
const NAMED_VALUE =
  /(?:(?:api|access|private|secret|auth|encryption)[_\s-]?key|secret|token|passwd|password|passphrase|비밀번호|비번|암호|토큰|(?<![가-힣])키)[A-Za-z0-9_-]*['"`]?\s*(?:[:=]|은|는|이|가|is\b)?\s*['"`]?([^\s'"`,]{8,})/gi
const AUTH_HEADER = /\b(?:bearer|basic)\s+([A-Za-z0-9._~+/=-]{16,})/gi
const LONG_RANDOM = /[A-Za-z0-9_-]{32,}/g

function looksRandom(value: string): boolean {
  if (value.includes('://') || /[()[\]{}<>$\\]/.test(value) || /\/.*\./.test(value)) {
    return false
  }
  return /\d/.test(value) && /[A-Za-z]/.test(value)
}

function hasLongRandom(text: string): boolean {
  return [...text.matchAll(LONG_RANDOM)].some(
    ([value]) =>
      /[a-z]/.test(value) && /[A-Z]/.test(value) && (value.match(/\d/g)?.length ?? 0) >= 3
  )
}

/** Names the kind of secret found; the value itself is never returned. */
export function findSecret(text: string): string | null {
  const known = KNOWN.find(({ regex }) => regex.test(text))
  if (known) {
    return known.name
  }
  for (const [name, regex] of [
    ['named secret', NAMED_VALUE],
    ['authorization header', AUTH_HEADER]
  ] as const) {
    if ([...text.matchAll(regex)].some((match) => looksRandom(match[1] ?? ''))) {
      return name
    }
  }
  return hasLongRandom(text) ? 'long random value' : null
}
