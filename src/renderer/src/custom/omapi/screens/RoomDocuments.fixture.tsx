import { defineFixture } from '../../../component-fixtures/component-fixture'
import { RoomDocuments } from './RoomScreen'

type Doc = React.ComponentProps<typeof RoomDocuments>['docs'][number]

const doc = (stage: number, name: string, state: Doc['state'], date = ''): Doc => ({
  stage,
  name,
  state,
  date,
  path: date ? `docs/${name}` : ''
})

const DOCS: Doc[] = [
  doc(0, 'Project plan', 'locked', '2026-03-02'),
  doc(0, 'References', 'ready', '2026-03-04'),
  doc(0, 'Interview plan', 'off'),
  doc(1, 'Screen design', 'ready', '2026-03-11'),
  doc(1, 'Data design', 'missing'),
  doc(2, 'README', 'ready', '2026-03-20'),
  doc(2, 'Setup guide', 'missing'),
  doc(3, 'Test code', 'ready', '2026-03-21'),
  doc(4, 'Additional requirements', 'missing'),
  doc(1, 'Architecture diagram', 'undrawn')
]

const table = (docs: Doc[]) =>
  defineFixture({
    width: 760,
    render: () => <RoomDocuments docs={docs} onOpen={() => {}} onDraw={() => {}} />
  })

export const byStage = table(DOCS)
/** A server older than the app sends no stage. */
export const withoutStage = table(DOCS.map((item) => ({ ...item, stage: -1 })))
