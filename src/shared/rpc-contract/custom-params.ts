import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { OMAPI_SCREENS } from '../custom/omapi-screens'
import { ASK_KINDS, TASK_TIERS, WORKER_MODELS } from '../custom/orchestra-settings'

export const CustomOrchestraOpen = lazyZodSchema(() =>
  z
    .object({
      worktree: z.string().min(1, 'Missing worktree selector'),
      groupId: z.string().min(1).optional(),
      title: z.string().min(1).max(80).optional()
    })
    .strict()
)

export const CustomOmapiRead = lazyZodSchema(() =>
  z
    .object({
      screen: z.enum([...OMAPI_SCREENS, 'room']),
      project: z.string().min(1).max(512).optional(),
      page: z.number().int().min(1).optional()
    })
    .strict()
    .refine((value) => value.screen !== 'room' || value.project !== undefined, 'Missing project')
)

export const CustomOrchestraStop = lazyZodSchema(() =>
  z.object({ sessionId: z.string().min(1) }).strict()
)

export const CustomAsksAnswer = lazyZodSchema(() =>
  z.object({ id: z.string().min(1), answer: z.string().trim().min(1).max(20_000) }).strict()
)

export const CustomSettingsWrite = lazyZodSchema(() =>
  z
    .object({
      revision: z.string(),
      ask: z.partialRecord(z.enum(ASK_KINDS), z.boolean()).optional(),
      models: z.partialRecord(z.enum(TASK_TIERS), z.enum(WORKER_MODELS)).optional()
    })
    .strict()
)
