import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const TASK_STATES = ['asks', 'working', 'waiting', 'done', 'stopped', 'failed'] as const
export type OrchestraTaskState = (typeof TASK_STATES)[number]

/** Every conductor chat of a host; sent whole whenever one changes. */
export const OrchestraChatsFrame = lazyZodSchema(() => {
  const Task = z.object({ id: z.string(), name: z.string(), state: z.enum(TASK_STATES) })
  const Ask = z.object({
    id: z.string(),
    question: z.string(),
    why: z.string(),
    /** The recommended answer first. */
    answers: z.array(z.string())
  })
  const Report = z.object({
    /** `<orchestra>/<done>`, as the conductor's message names it. */
    id: z.string(),
    goal: z.string(),
    summary: z.string(),
    left: z.string().nullable(),
    pullRequests: z.array(z.object({ label: z.string(), url: z.string() })),
    decided: z.array(z.object({ question: z.string(), answer: z.string() })),
    checked: z.array(z.string())
  })
  const Chat = z.object({
    /** The conductor's chat and the ones /clear continued it into. */
    sessions: z.array(z.string()),
    workspace: z.string(),
    /** Work was handed over and neither reported nor stopped. */
    running: z.boolean().default(false),
    tasks: z.array(Task),
    asks: z.array(Ask),
    reports: z.array(Report)
  })
  return z.discriminatedUnion('type', [
    z.object({ type: z.literal('chats'), chats: z.array(Chat) }),
    z.object({ type: z.literal('end') })
  ])
})

export type OrchestraChatsFrame = z.infer<typeof OrchestraChatsFrame>
export type OrchestraChat = Extract<OrchestraChatsFrame, { type: 'chats' }>['chats'][number]
export type OrchestraTask = OrchestraChat['tasks'][number]
export type OrchestraAsk = OrchestraChat['asks'][number]
export type OrchestraReport = OrchestraChat['reports'][number]
