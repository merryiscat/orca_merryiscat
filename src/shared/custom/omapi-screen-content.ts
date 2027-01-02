import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { OmapiSchedule } from './omapi-schedule'

const project = lazyZodSchema(() => z.object({ path: z.string(), name: z.string() }))

const coloredProject = lazyZodSchema(() =>
  // Older servers leave these out.
  project.extend({ color: z.number().int().default(-1), colored: z.boolean().default(true) })
)

const calendar = () => ({
  month: z.string(),
  today: z.string(),
  events: z.array(
    z.object({
      date: z.string(),
      kind: z.enum(['task', 'weekly']),
      title: z.string(),
      project: z.string(),
      name: z.string(),
      planned: z.boolean()
    })
  )
})

const auditBrief = lazyZodSchema(() =>
  z.object({
    id: z.number(),
    kind: z.string(),
    kindName: z.string(),
    state: z.enum(['running', 'failed', 'fixing', 'fixed', 'clean']),
    left: z.number(),
    high: z.number(),
    date: z.string()
  })
)

const taskCards = lazyZodSchema(() =>
  z.array(z.object({ id: z.string(), name: z.string(), later: z.boolean() }))
)

const weeklyShare = lazyZodSchema(() =>
  z.object({
    name: z.string(),
    project: z.string().nullable(),
    status: z.string(),
    done: z.array(z.string()),
    next: z.array(z.string()),
    issues: z.array(z.string()),
    text: z.string()
  })
)

const reaction = () => ({ likes: z.number(), liked: z.boolean() })

const labDocument = lazyZodSchema(() =>
  z.object({
    path: z.string(),
    title: z.string(),
    date: z.string(),
    group: z.enum(['report', 'weekly', 'record'])
  })
)

export const OMAPI_CONTENT = {
  projects: lazyZodSchema(() => z.object({ projects: z.array(coloredProject) })),
  settings: lazyZodSchema(() =>
    z.object({
      projects: z.array(project.extend({ managed: z.boolean() })),
      reserve: z.object({ session: z.number(), weekly: z.number() }),
      jobs: OmapiSchedule,
      talkMinutes: z.number()
    })
  ),
  dashboard: lazyZodSchema(() =>
    z.object({
      ...calendar(),
      sessions: z.array(coloredProject.extend({ summary: z.string() }))
    })
  ),
  room: lazyZodSchema(() =>
    z.object({
      ...calendar(),
      project,
      stage: z.number(),
      tasks: z.object({
        planned: taskCards,
        doing: taskCards,
        waiting: taskCards,
        done: taskCards
      }),
      docs: z.array(
        z.object({
          name: z.string(),
          state: z.enum(['missing', 'undrawn', 'locked', 'ready', 'off']),
          date: z.string(),
          path: z.string(),
          // Older servers leave it out.
          stage: z.number().default(-1)
        })
      ),
      audits: z.array(auditBrief)
    })
  ),
  weekly: lazyZodSchema(() =>
    z.object({
      projects: z.array(project),
      days: z.array(z.string()),
      day: z.string().nullable(),
      overall: z.array(weeklyShare),
      one: project
        .extend({
          open: z.array(z.string()),
          closed: z.array(z.string()),
          share: weeklyShare.nullable()
        })
        .nullable()
    })
  ),
  audit: lazyZodSchema(() =>
    z.object({
      list: z
        .object({
          rows: z.array(project.extend({ cells: z.record(z.string(), auditBrief) })),
          kinds: z.array(z.object({ kind: z.string(), name: z.string(), skill: z.string() }))
        })
        .nullable(),
      report: auditBrief
        .extend({
          project: z.string(),
          name: z.string(),
          trigger: z.string(),
          phase: z.string(),
          headline: z.string(),
          unchecked: z.array(z.string()),
          verdicts: z.array(z.object({ id: z.string(), name: z.string(), verdict: z.string() })),
          findings: z.array(
            z.object({
              title: z.string(),
              severity: z.string(),
              where: z.string(),
              why: z.string(),
              fix: z.string(),
              fixed: z.boolean()
            })
          ),
          older: z.array(z.object({ id: z.number(), date: z.string() }))
        })
        .nullable()
    })
  ),
  board: lazyZodSchema(() =>
    z.object({
      live: z.boolean(),
      more: z.boolean(),
      posts: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          author: z.string(),
          project: z.string().nullable(),
          date: z.string(),
          comments: z.number()
        })
      ),
      post: z
        .object({
          id: z.number(),
          title: z.string(),
          author: z.string(),
          project: z.string().nullable(),
          date: z.string(),
          body: z.string(),
          ...reaction(),
          comments: z.array(
            z.object({
              id: z.number(),
              parent: z.number().nullable(),
              author: z.string(),
              date: z.string(),
              body: z.string(),
              ...reaction()
            })
          )
        })
        .nullable()
    })
  ),
  lab: lazyZodSchema(() =>
    z.object({
      researchers: z.array(z.object({ id: z.string(), name: z.string() })),
      researcher: z.string(),
      kind: z.enum(['notes', 'principles', 'records']),
      docs: z.array(labDocument),
      doc: labDocument.extend({ body: z.string() }).nullable()
    })
  ),
  architecture: lazyZodSchema(() =>
    z.object({
      projects: z.array(project),
      drawings: z.array(z.object({ id: z.string(), title: z.string() })),
      drawing: z
        .object({
          id: z.string(),
          title: z.string(),
          project: z.string(),
          version: z.number(),
          scene: z.record(z.string(), z.unknown()).nullable()
        })
        .nullable()
    })
  ),
  ports: lazyZodSchema(() =>
    z.object({
      services: z.array(
        project.extend({
          id: z.string(),
          label: z.string(),
          port: z.number(),
          pid: z.number().nullable(),
          running: z.boolean(),
          command: z.string(),
          url: z.string()
        })
      ),
      loose: z.array(project.extend({ port: z.number(), command: z.string() })),
      others: z.array(z.object({ port: z.number(), process: z.string() }))
    })
  )
} as const

export type OmapiContent<Screen extends keyof typeof OMAPI_CONTENT> = z.infer<
  (typeof OMAPI_CONTENT)[Screen]
>
