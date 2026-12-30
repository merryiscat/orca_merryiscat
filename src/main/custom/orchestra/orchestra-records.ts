import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'

// Written by custom/orchestra/src/records; only the parts this host reads are named.
const PlanTask = lazyZodSchema(() => z.object({ id: z.string(), title: z.string() }))
const Orchestra = lazyZodSchema(() =>
  z.object({
    id: z.string(),
    run: z.string(),
    workspace: z.string(),
    plan: z.object({ goal: z.string(), tasks: z.array(PlanTask) })
  })
)
const Base = lazyZodSchema(() =>
  z.object({ id: z.string(), at: z.string(), orchestra: z.string() })
)
const OfTask = lazyZodSchema(() => Base.extend({ task: z.string() }))

const Decision = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    OfTask.extend({ kind: z.literal('assign') }),
    OfTask.extend({ kind: z.literal('started'), dispatch: z.string() }),
    OfTask.extend({ kind: z.literal('start_failed') }),
    OfTask.extend({ kind: z.literal('follow_up'), dispatch: z.string() }),
    OfTask.extend({
      kind: z.literal('result'),
      result: z.enum(['succeeded', 'failed', 'rejected'])
    }),
    OfTask.extend({ kind: z.literal('dropped') }),
    Base.extend({ kind: z.literal('tasks_added'), tasks: z.array(PlanTask) }),
    Base.extend({ kind: z.literal('pr'), url: z.string() }),
    Base.extend({ kind: z.enum(['stopped', 'resumed']) }),
    Base.extend({
      kind: z.literal('done'),
      summary: z.string(),
      checked: z.array(z.string()),
      left: z.string().nullable()
    })
  ])
)
const Answer = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    OfTask.extend({
      kind: z.literal('scope'),
      message: z.string().nullable(),
      dispatch: z.string(),
      question: z.string(),
      inside: z.boolean()
    }),
    OfTask.extend({
      kind: z.literal('answer'),
      scope: z.string().nullable(),
      message: z.string().nullable(),
      question: z.string(),
      answer: z.string(),
      by: z.string(),
      changes: z.string().nullable()
    }),
    OfTask.extend({ kind: z.literal('undelivered'), of: z.string() })
  ])
)
const Ask = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    OfTask.extend({
      kind: z.literal('open'),
      message: z.string().nullable(),
      question: z.string(),
      recommend: z.string(),
      options: z.array(z.string()),
      why: z.string()
    }),
    OfTask.extend({ kind: z.literal('closed'), of: z.string(), answer: z.string() }),
    OfTask.extend({ kind: z.literal('undelivered'), of: z.string() })
  ])
)
const Review = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    OfTask.extend({ kind: z.literal('review'), findings: z.array(z.string()) }),
    Base.extend({
      kind: z.enum(['debate', 'debate_round']),
      sides: z.array(z.object({ dispatch: z.string() }))
    })
  ])
)

export type OrchestraRecord = z.infer<typeof Orchestra>
export type DecisionRecord = z.infer<typeof Decision>
export type AnswerRecord = z.infer<typeof Answer>
export type AskRecord = z.infer<typeof Ask>
export type OpenAskRecord = Extract<AskRecord, { kind: 'open' }>

/** The folders a reader of the records has to watch. */
export const RECORD_FOLDERS = ['orchestras', 'decisions', 'answers', 'asks'] as const

export function customHome(): string {
  return process.env.ORCA_CUSTOM_HOME || join(homedir(), '.local', 'share', 'orca-custom')
}

function parseWith<T>(schema: z.ZodType<T>, text: string): T | null {
  try {
    return schema.safeParse(JSON.parse(text)).data ?? null
  } catch {
    // A crash can cut the last line short; the lines before it still count.
    return null
  }
}

/** Months only grow, so a file is parsed again only once its size or time moved. */
class RecordFolder<T> {
  private readonly parsed = new Map<string, { size: number; changed: number; values: T[] }>()

  constructor(
    private readonly folder: string,
    private readonly extension: '.json' | '.jsonl',
    private readonly schema: z.ZodType<T>
  ) {}

  async read(): Promise<T[]> {
    const path = join(customHome(), this.folder)
    const names = await readdir(path).catch(() => [])
    const files = names.filter((name) => name.endsWith(this.extension)).toSorted()
    return (await Promise.all(files.map((name) => this.readFile(join(path, name))))).flat()
  }

  private async readFile(file: string): Promise<T[]> {
    try {
      const { size, mtimeMs: changed } = await stat(file)
      const known = this.parsed.get(file)
      if (known?.size === size && known.changed === changed) {
        return known.values
      }
      const text = await readFile(file, 'utf8')
      const values = (this.extension === '.json' ? [text] : text.split('\n')).flatMap(
        (part) => parseWith(this.schema, part) ?? []
      )
      this.parsed.set(file, { size, changed, values })
      return values
    } catch {
      return []
    }
  }
}

const orchestras = new RecordFolder('orchestras', '.json', Orchestra)
const decisions = new RecordFolder('decisions', '.jsonl', Decision)
const answers = new RecordFolder('answers', '.jsonl', Answer)
const asks = new RecordFolder('asks', '.jsonl', Ask)
const reviews = new RecordFolder('reviews', '.jsonl', Review)

export const readOrchestras = () => orchestras.read()
export const readDecisions = () => decisions.read()
export const readAnswers = () => answers.read()
export const readAsks = () => asks.read()
export const readReviews = () => reviews.read()

export function openAsks(records: readonly AskRecord[]): OpenAskRecord[] {
  const closed = new Set<string>()
  for (const record of records) {
    if (record.kind === 'closed') {
      closed.add(record.of)
    } else if (record.kind === 'undelivered') {
      closed.delete(record.of)
    }
  }
  return records.filter(
    (record): record is OpenAskRecord => record.kind === 'open' && !closed.has(record.id)
  )
}

export function isStopped(records: readonly DecisionRecord[]): boolean {
  return (
    records.findLast(({ kind }) => kind === 'stopped' || kind === 'resumed')?.kind === 'stopped'
  )
}

/** Follow-ups move a task to a new dispatch, so one task can own several. */
export function taskOfDispatch(
  records: readonly DecisionRecord[],
  dispatch: string
): { orchestra: string; task: string } | null {
  return (
    records.find(
      (record): record is Extract<DecisionRecord, { dispatch: string }> =>
        (record.kind === 'started' || record.kind === 'follow_up') && record.dispatch === dispatch
    ) ?? null
  )
}
