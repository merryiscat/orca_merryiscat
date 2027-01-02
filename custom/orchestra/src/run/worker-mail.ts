import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BadInputError } from '../errors.ts'
import { isRecord, orca, textField, type OrcaResult } from './orca-command.ts'

export type Mail = { id: string; type: string; dispatch: string | null; body: string; at: string }

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function dispatchOf(payload: unknown): string | null {
  try {
    const parsed: unknown = typeof payload === 'string' ? JSON.parse(payload) : payload
    return (isRecord(parsed) && text(parsed.dispatchId)) || null
  } catch {
    return null
  }
}

/** Oldest first, bodies whole. */
export async function readMail(run: string): Promise<Mail[]> {
  const { messages } = await orca([
    'orchestration',
    'inbox',
    '--run',
    run,
    '--limit',
    '500',
    '--full'
  ])
  return (Array.isArray(messages) ? messages : [])
    .filter(isRecord)
    .toSorted((a, b) => Number(a.sequence) - Number(b.sequence))
    .map(({ id, type, payload, body, created_at }) => ({
      id: text(id),
      type: text(type),
      dispatch: dispatchOf(payload),
      body: text(body),
      at: text(created_at)
    }))
}

/** Questions whose worker still waits for the answer: Orca has not told it to decide alone. */
export async function heldQuestions(run: string): Promise<string[]> {
  const { messages } = await orca([
    'orchestration',
    'inbox',
    '--run',
    run,
    '--pending-questions',
    '--limit',
    '500'
  ])
  return (Array.isArray(messages) ? messages : [])
    .filter(isRecord)
    .filter(({ askerTold }) => !askerTold)
    .map(({ id }) => text(id))
}

export async function findQuestion(run: string, id: string): Promise<Mail & { dispatch: string }> {
  const mail = (await readMail(run)).find((item) => item.id === id && item.type === 'question')
  if (!mail?.dispatch) {
    throw new BadInputError(`${id} is not a question from one of this orchestra's workers`)
  }
  return { ...mail, dispatch: mail.dispatch }
}

async function withBody<T>(body: string, act: (file: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), 'orchestra-'))
  try {
    const file = join(folder, 'body.md')
    await writeFile(file, body)
    return await act(file)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

/** Returns the dispatch to talk to next: Orca reopens a finished worker under a new one. */
export async function sendToWorker(
  run: string,
  dispatch: string,
  subject: string,
  body: string
): Promise<string> {
  const receipt = await withBody(body, (file) =>
    orca([
      'orchestration',
      'send',
      '--run',
      run,
      '--to',
      `dispatch:${dispatch}`,
      '--subject',
      subject,
      '--body-file',
      file
    ])
  )
  return text(receipt.dispatchId) || dispatch
}

/** From a worker: only an escalation wakes the conductor, as Orca just notes a worker's status on its task. */
export async function tellConductor(run: string, subject: string, body: string): Promise<void> {
  await withBody(body, (file) =>
    orca([
      'orchestration',
      'send',
      '--run',
      run,
      '--to',
      `run:${run}`,
      '--type',
      'escalation',
      '--subject',
      subject,
      '--body-file',
      file
    ])
  )
}

/** The server lets exactly these through to a waiting worker without a judgement. */
export const WAITING = {
  person: ['사용자에게 묻는 중', '사용자에게 묻고 있다. 답이 오면 전한다. 그때까지 기다린다.'],
  second: ['답을 정하는 중', '답을 정하고 있다. 정해지면 전한다. 그때까지 기다린다.']
} as const

/** Without mail on the question's thread, Orca tells the worker to decide alone once the conductor rests. */
export async function tellWaiting(
  run: string,
  dispatch: string,
  message: string,
  on: keyof typeof WAITING
): Promise<void> {
  const [subject, body] = WAITING[on]
  await withBody(body, (file) =>
    orca([
      'orchestration',
      'send',
      '--run',
      run,
      '--to',
      `dispatch:${dispatch}`,
      '--thread-id',
      message,
      '--subject',
      subject,
      '--body-file',
      file
    ])
  )
}

export async function replyTo(run: string, message: string, body: string): Promise<string> {
  const receipt = await withBody(body, (file) =>
    orca(['orchestration', 'reply', '--run', run, '--id', message, '--body-file', file])
  )
  return textField(receipt, 'messageId')
}

export async function workersOf(orcaRun: string): Promise<OrcaResult[]> {
  const found: OrcaResult[] = []
  let page: string[] = []
  do {
    const reply = await orca([
      'orchestration',
      'worker-list',
      '--run',
      orcaRun,
      '--limit',
      '100',
      ...page
    ])
    found.push(...(Array.isArray(reply.workers) ? reply.workers : []).filter(isRecord))
    page = typeof reply.nextCursor === 'string' ? ['--cursor', reply.nextCursor] : []
  } while (page.length > 0)
  return found
}

export async function workerOutcome(
  dispatch: string
): Promise<{ outcome: string; live: boolean; working: boolean }> {
  const shown = await orca(['orchestration', 'worker-show', '--dispatch', dispatch, '--full'])
  const projection = isRecord(shown.projection) ? shown.projection : {}
  const liveness = isRecord(projection.liveness) ? projection.liveness : {}
  const stage = isRecord(projection.stage) ? projection.stage : {}
  const live = liveness.verdict === 'live'
  return {
    outcome: text(projection.outcome) || 'unknown',
    live,
    working: live && stage.activity === 'working'
  }
}

/** The worker's last written words, for one that stopped without asking or reporting. */
export async function lastWords(dispatch: string): Promise<string> {
  const { transcript } = await orca([
    'orchestration',
    'worker-read',
    '--dispatch',
    dispatch,
    '--source',
    'transcript'
  ])
  const messages = isRecord(transcript) ? transcript.messages : null
  for (const message of Array.isArray(messages) ? messages.toReversed() : []) {
    if (isRecord(message) && message.role === 'assistant' && Array.isArray(message.blocks)) {
      const words = message.blocks
        .filter(isRecord)
        .map((block) => text(block.text))
        .filter(Boolean)
      if (words.length > 0) {
        return words.join('\n')
      }
    }
  }
  return ''
}
