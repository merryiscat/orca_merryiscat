import { readFileSync } from 'node:fs'
import { BadInputError } from '../errors.ts'

export function readInput(file: string | undefined): string {
  try {
    return readFileSync(file ?? 0, 'utf8')
  } catch {
    throw new BadInputError('input could not be read')
  }
}

export function readJson(file: string | undefined): unknown {
  const text = readInput(file)
  try {
    return JSON.parse(text)
  } catch {
    throw new BadInputError('input is not JSON')
  }
}

/** Reads named fields from JSON input and refuses anything it does not know. */
export class Fields {
  readonly #raw: Record<string, unknown>

  constructor(value: unknown, known: readonly string[]) {
    this.#raw = typeof value === 'object' && value !== null ? { ...value } : {}
    const unknown = Object.keys(this.#raw).filter((name) => !known.includes(name))
    if (unknown.length > 0) {
      throw new BadInputError(`unknown field ${unknown.join(', ')}; known: ${known.join(', ')}`)
    }
  }

  text(name: string): string {
    const value = this.optional(name)
    if (value === null) {
      throw new BadInputError(`${name} is missing`)
    }
    return value
  }

  optional(name: string): string | null {
    const value = this.#raw[name]
    if (value !== undefined && typeof value !== 'string') {
      throw new BadInputError(`${name} must be text`)
    }
    return value?.trim() || null
  }

  list(name: string): string[] {
    const value: unknown = this.#raw[name] ?? []
    if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
      throw new BadInputError(`${name} must be a list of text`)
    }
    return value.map((item) => item.trim()).filter(Boolean)
  }

  flag(name: string): boolean {
    const value = this.#raw[name]
    if (typeof value !== 'boolean') {
      throw new BadInputError(`${name} must be true or false`)
    }
    return value
  }

  records(name: string): unknown[] {
    const value: unknown = this.#raw[name] ?? []
    if (!Array.isArray(value)) {
      throw new BadInputError(`${name} must be a list`)
    }
    return value
  }

  oneOf<T extends string>(name: string, options: readonly T[]): T {
    const value = options.find((option) => option === this.#raw[name])
    if (!value) {
      throw new BadInputError(`${name} must be one of ${options.join(', ')}`)
    }
    return value
  }
}
