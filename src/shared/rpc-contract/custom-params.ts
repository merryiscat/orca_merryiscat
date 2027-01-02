import { z } from 'zod'
import { OmapiSchedule } from '../custom/omapi-schedule'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { LAB_KINDS, OMAPI_SCREENS } from '../custom/omapi-screens'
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

const projectPath = lazyZodSchema(() => z.string().min(1).max(4096))
const drawingId = lazyZodSchema(() => z.string().regex(/^[a-f0-9]{12}$/))

export const CustomOmapiRead = lazyZodSchema(() =>
  z
    .object({
      screen: z.enum([...OMAPI_SCREENS, 'room', 'projects', 'settings']),
      project: projectPath.optional(),
      item: z.string().min(1).max(512).optional(),
      kind: z.enum(LAB_KINDS).optional(),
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

export const CustomOmapiService = lazyZodSchema(() =>
  z.discriminatedUnion('to', [
    z.object({ id: z.string().min(1).max(200), to: z.literal('start') }).strict(),
    z
      .object({
        id: z.string().min(1).max(200),
        to: z.literal('stop'),
        /** The process the person confirmed. */
        pid: z.number().int().positive()
      })
      .strict()
  ])
)

export const CustomOmapiBoardWrite = lazyZodSchema(() =>
  z
    .object({
      post: z.number().int().positive(),
      /** The comment replied to or liked. */
      comment: z.number().int().positive().optional(),
      write: z.union([z.object({ text: z.string().min(1).max(20_000) }), z.literal('like')])
    })
    .strict()
)

export const CustomOmapiSettingsSave = lazyZodSchema(() =>
  z
    .object({
      project: z
        .object({ path: projectPath, name: z.string().min(1).max(200), managed: z.boolean() })
        .optional(),
      reserve: z
        .object({
          session: z.number().int().min(0).max(90),
          weekly: z.number().int().min(0).max(90)
        })
        .optional(),
      schedule: OmapiSchedule.optional(),
      talkMinutes: z.number().int().min(1).max(180).optional(),
      /** The managed projects' paths, first to last. */
      order: z.array(projectPath).min(1).max(500).optional()
    })
    .strict()
)

export const CustomOmapiArchCreate = lazyZodSchema(() =>
  z.object({ title: z.string().min(1).max(80), project: z.string().max(4096).default('') }).strict()
)

const uploadId = lazyZodSchema(() => z.uuid())

/** A paired host closes the socket on a frame over 1 MiB, so drawings arrive in parts. */
export const ARCH_UPLOAD_PART_CHARS = 200_000

export const CustomOmapiArchUpload = lazyZodSchema(() =>
  z
    .object({
      upload: uploadId,
      part: z.number().int().min(0),
      text: z.string().min(1).max(ARCH_UPLOAD_PART_CHARS)
    })
    .strict()
)

export const CustomOmapiArchSave = lazyZodSchema(() =>
  z
    .object({
      id: drawingId,
      /** The version that was read; the save is refused when another one landed since. */
      version: z.number().int().min(0),
      title: z.string().min(1).max(80).optional(),
      project: z.string().max(4096).optional(),
      /** The scene, sent ahead in parts. */
      upload: uploadId.optional()
    })
    .strict()
)

export const CustomOmapiArchExport = lazyZodSchema(() =>
  z
    .object({
      id: drawingId,
      project: projectPath,
      stage: z.enum(['plan', 'design']),
      name: z.string().min(1).max(60),
      /** The base64 PNG, sent ahead in parts. */
      upload: uploadId
    })
    .strict()
)

export const CustomOmapiArchDelete = lazyZodSchema(() => z.object({ id: drawingId }).strict())
