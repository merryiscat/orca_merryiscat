import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const OMAPI_JOBS = ['weekly', 'audit', 'board', 'lab', 'next'] as const
export type OmapiJob = (typeof OMAPI_JOBS)[number]

export const OMAPI_WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const

const JobTime = lazyZodSchema(() =>
  z.object({
    day: z.enum(['off', 'daily', ...OMAPI_WEEKDAYS]),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
  })
)

export type OmapiJobTime = z.infer<typeof JobTime>

export const OmapiSchedule = lazyZodSchema(() =>
  z.object({
    weekly: JobTime,
    audit: JobTime,
    board: JobTime,
    lab: JobTime,
    next: JobTime
  })
)
