import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { OMAPI_SCREENS } from '../custom/omapi-screens'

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
