import { Toaster } from '@/components/ui/sonner'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { OmapiProjectList } from './OmapiProjectList'

const PROJECTS = [
  'billing-service',
  'marketing-site',
  'mobile-app',
  'data-pipeline',
  'docs-portal',
  'enterprise-billing-reconciliation-service'
].map((name, color) => ({ name, path: `/p/${name}`, color, colored: color !== 4 }))

/** A server that keeps the order it is given, or refuses it. */
function serveProjects(refuses = false): void {
  let projects = PROJECTS
  Reflect.set(
    window.api.runtime,
    'call',
    async ({ method, params }: { method: string; params?: { order?: string[] } }) => {
      if (method === 'custom.omapi.settings.save') {
        if (refuses) {
          return {
            id: 'fixture',
            ok: false,
            error: { code: 'internal_error', message: 'custom_omapi: refused' },
            _meta: { runtimeId: 'fixture' }
          }
        }
        projects = (params?.order ?? []).flatMap((path) =>
          PROJECTS.filter((project) => project.path === path)
        )
      }
      return {
        id: 'fixture',
        ok: true,
        result: method === 'custom.omapi.read' ? { content: { projects } } : { bots: [], ok: true },
        _meta: { runtimeId: 'fixture' }
      }
    }
  )
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms))

async function findRow(frame: HTMLElement, name: string): Promise<HTMLElement> {
  for (let waited = 0; waited < 5000; waited += 50) {
    const row = [...frame.querySelectorAll('button')].find((button) => button.textContent === name)
    if (row) {
      return row
    }
    await wait(50)
  }
  throw new Error(`No row ${name}`)
}

async function dragRow(frame: HTMLElement, from: string, to: string): Promise<() => Promise<void>> {
  const row = await findRow(frame, from)
  const start = row.getBoundingClientRect()
  const end = (await findRow(frame, to)).getBoundingClientRect()
  const clientX = start.left + 40
  const at = (top: number): MouseEventInit => ({
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX,
    clientY: top + start.height / 2
  })
  row.dispatchEvent(new MouseEvent('mousedown', at(start.top)))
  for (const part of [0.2, 0.6, 1]) {
    await wait(50)
    document.dispatchEvent(
      new MouseEvent('mousemove', at(start.top + (end.top - start.top) * part))
    )
  }
  await wait(400)
  return async () => {
    document.dispatchEvent(new MouseEvent('mouseup', at(end.top)))
    await wait(600)
  }
}

const list = (): React.JSX.Element => (
  <div className="flex h-96">
    <OmapiProjectList
      location={{ screen: 'room', project: '/p/marketing-site' }}
      target={{ kind: 'local' }}
    />
    <Toaster />
  </div>
)

export const resting = defineFixture({ width: 460, setup: () => serveProjects(), render: list })

export const dragging = defineFixture({
  width: 460,
  setup: () => serveProjects(),
  render: list,
  interact: async (frame) => {
    await dragRow(frame, 'billing-service', 'data-pipeline')
  }
})

export const dropped = defineFixture({
  width: 460,
  setup: () => serveProjects(),
  render: list,
  interact: async (frame) => {
    const drop = await dragRow(frame, 'billing-service', 'data-pipeline')
    await drop()
  }
})

export const refused = defineFixture({
  width: 460,
  setup: () => serveProjects(true),
  render: list,
  interact: async (frame) => {
    const drop = await dragRow(frame, 'billing-service', 'data-pipeline')
    await drop()
  }
})
