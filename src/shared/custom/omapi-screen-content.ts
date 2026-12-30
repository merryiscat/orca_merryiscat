import { z } from 'zod'

const project = z.object({ path: z.string(), name: z.string() })

const calendar = {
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
}

const auditBrief = z.object({
  id: z.number(),
  kind: z.string(),
  kindName: z.string(),
  state: z.enum(['running', 'failed', 'fixing', 'fixed', 'clean']),
  left: z.number(),
  high: z.number(),
  date: z.string()
})

const taskCards = z.array(z.object({ id: z.string(), name: z.string(), later: z.boolean() }))

const weeklyShare = z.object({
  name: z.string(),
  project: z.string().nullable(),
  status: z.string(),
  done: z.array(z.string()),
  next: z.array(z.string()),
  issues: z.array(z.string()),
  text: z.string()
})

const reaction = { likes: z.number(), liked: z.boolean() }

const labDocument = z.object({
  path: z.string(),
  title: z.string(),
  date: z.string(),
  group: z.enum(['report', 'weekly', 'record'])
})

export const OMAPI_CONTENT = {
  projects: z.object({ projects: z.array(project) }),
  settings: z.object({
    projects: z.array(project.extend({ managed: z.boolean() })),
    reserve: z.object({ session: z.number(), weekly: z.number() })
  }),
  dashboard: z.object({
    ...calendar,
    sessions: z.array(project.extend({ summary: z.string() }))
  }),
  room: z.object({
    ...calendar,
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
        path: z.string()
      })
    ),
    audits: z.array(auditBrief)
  }),
  weekly: z.object({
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
  }),
  audit: z.object({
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
  }),
  board: z.object({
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
        ...reaction,
        comments: z.array(
          z.object({
            id: z.number(),
            parent: z.number().nullable(),
            author: z.string(),
            date: z.string(),
            body: z.string(),
            ...reaction
          })
        )
      })
      .nullable()
  }),
  agents: z.object({
    rows: z.array(project.extend({ points: z.number(), lessons: z.array(z.string()) }))
  }),
  lab: z.object({
    researchers: z.array(z.object({ id: z.string(), name: z.string() })),
    researcher: z.string(),
    kind: z.enum(['notes', 'principles', 'records']),
    docs: z.array(labDocument),
    doc: labDocument.extend({ body: z.string() }).nullable()
  }),
  architecture: z.object({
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
  }),
  ports: z.object({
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
} as const

export type OmapiContent<Screen extends keyof typeof OMAPI_CONTENT> = z.infer<
  (typeof OMAPI_CONTENT)[Screen]
>
