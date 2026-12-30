import React, { useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { OMAPI_CONTENT, type OmapiContent } from '../../../../../shared/custom/omapi-screen-content'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { RailPageBody } from '@/components/rail-page/RailPage'
import { RailPageToolbar } from '@/components/rail-page/RailPageToolbar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { useConfirmationDialog } from '@/lib/confirmation/confirmation-dialog-context'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { appStoreActions } from '@/store/actions'
import { DrawingCanvas, type DrawingCanvasHandle } from '../DrawingCanvas'
import { DrawingSaver, type SaveState } from '../drawing-saver'
import { OmapiBotPane } from '../OmapiBotPane'
import { OmapiEmpty, OmapiReadBody, OmapiReadFailure } from '../OmapiReadState'
import { OmapiSelect } from '../OmapiSelect'
import { DRAWING_BOT, useOmapiBots } from '../omapi-bots'
import { OmapiHeader } from '../omapi-layout'
import { omapiScreenLabel } from '../omapi-screen-presentation'
import { SaveDrawingDialog } from '../SaveDrawingDialog'
import { useOmapiContent, type OmapiRead } from '../use-omapi-content'

type Architecture = OmapiContent<'architecture'>
type Drawing = NonNullable<Architecture['drawing']>

const openDrawing = (item?: string): void =>
  appStoreActions.openOmapiPage({ screen: 'architecture', item })

function useNewDrawing(target: RuntimeClientTarget, onMade: () => void): () => void {
  const t = useTranslate()
  return () => {
    callRuntimeRpc(target, 'custom.omapi.arch.create', {
      title: t('custom.omapi.newDrawing', 'New drawing'),
      project: ''
    }).then(
      ({ id }) => {
        openDrawing(id)
        onMade()
      },
      (error: unknown) => {
        console.warn('[omapi] making a drawing failed', error)
        toast.error(t('custom.omapi.newDrawingFailed', "Couldn't make a drawing."))
      }
    )
  }
}

function DrawingEditor({
  target,
  drawing,
  architecture,
  read
}: {
  target: RuntimeClientTarget
  drawing: Drawing
  architecture: Architecture
  read: OmapiRead<Architecture>
}): React.JSX.Element {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const canvas = useRef<DrawingCanvasHandle>(null)
  const [state, setState] = useState<SaveState>('saved')
  const [exporting, setExporting] = useState(false)
  const [title, setTitle] = useState(drawing.title)
  const [project, setProject] = useState(drawing.project)
  const [shown, setShown] = useState(drawing)
  const [saver, setSaver] = useState(
    () => new DrawingSaver(target, drawing.id, drawing.version, setState)
  )
  // Another writer's save shows up here once nothing of ours is waiting.
  if (drawing.version > saver.version && state === 'saved') {
    setShown(drawing)
    setTitle(drawing.title)
    setProject(drawing.project)
    setSaver(new DrawingSaver(target, drawing.id, drawing.version, setState))
  }
  const newDrawing = useNewDrawing(target, read.reload)
  const takeTheirs = (): void => {
    setState('saved')
    read.reload()
  }
  const remove = async (): Promise<void> => {
    const sure = await confirm({
      title: t('custom.omapi.deleteDrawing', 'Delete drawing'),
      subtitle: title,
      confirmLabel: t('custom.omapi.delete', 'Delete'),
      confirmVariant: 'destructive'
    })
    if (!sure) {
      return
    }
    try {
      await callRuntimeRpc(target, 'custom.omapi.arch.delete', { id: drawing.id })
      openDrawing()
      read.reload()
    } catch (error) {
      console.warn('[omapi] deleting the drawing failed', error)
      toast.error(t('custom.omapi.deleteFailed', "Couldn't delete the drawing."))
    }
  }
  const renamed = title.trim()
  return (
    <>
      <OmapiHeader
        title={omapiScreenLabel(t, 'architecture')}
        meta={
          state === 'saving'
            ? t('custom.omapi.saving', 'Saving')
            : state === 'saved'
              ? t('custom.omapi.saved', 'Saved')
              : null
        }
        actions={
          <Button size="sm" onClick={() => setExporting(true)}>
            {t('custom.omapi.exportDrawing', 'Save as deliverable')}
          </Button>
        }
      />
      <RailPageToolbar
        start={
          <div className="flex items-center gap-2">
            <Input
              aria-label={t('custom.omapi.drawingTitle', 'Drawing title')}
              className="h-7 w-44"
              maxLength={80}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.currentTarget.blur()
                }
              }}
              onBlur={() => {
                if (renamed && renamed !== shown.title) {
                  setShown({ ...shown, title: renamed })
                  saver.change({ title: renamed })
                }
              }}
            />
            <OmapiSelect
              label={t('custom.omapi.otherDrawing', 'Other drawing')}
              value={drawing.id}
              options={architecture.drawings.map((entry) => ({
                value: entry.id,
                label: entry.id === drawing.id ? title : entry.title
              }))}
              onChange={openDrawing}
            />
            <Button variant="outline" size="xs" onClick={newDrawing}>
              <Plus />
              {t('custom.omapi.newDrawing', 'New drawing')}
            </Button>
          </div>
        }
        end={
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">
              {t('custom.omapi.projectToRead', 'Project to read')}
            </span>
            <OmapiSelect
              label={t('custom.omapi.projectToRead', 'Project to read')}
              value={project}
              options={architecture.projects.map(({ path, name }) => ({
                value: path,
                label: name
              }))}
              onChange={(next) => {
                setProject(next)
                saver.change({ project: next })
              }}
            />
            <Button
              variant="outline"
              size="xs"
              className="text-destructive"
              onClick={() => void remove()}
            >
              {t('custom.omapi.deleteDrawing', 'Delete drawing')}
            </Button>
          </div>
        }
      />
      {state === 'failed' ? (
        <OmapiReadFailure
          message={t('custom.omapi.saveFailed', "Couldn't save the drawing.")}
          onRetry={() => saver.retry()}
        />
      ) : state === 'changed' ? (
        <OmapiReadFailure
          message={t('custom.omapi.drawingChanged', 'The drawing was changed somewhere else.')}
          onRetry={takeTheirs}
        />
      ) : null}
      <DrawingCanvas
        ref={canvas}
        loadKey={`${shown.id}:${shown.version}`}
        scene={shown.scene}
        onChange={(scene) => saver.change({ scene })}
      />
      {exporting ? (
        <SaveDrawingDialog
          target={target}
          drawing={{ ...drawing, title: renamed || drawing.title, project }}
          projects={architecture.projects}
          png={() => canvas.current?.png() ?? Promise.resolve(null)}
          onClose={() => setExporting(false)}
        />
      ) : null}
    </>
  )
}

export function ArchitectureScreen({
  target,
  item
}: {
  target: RuntimeClientTarget
  item?: string
}): React.JSX.Element {
  const t = useTranslate()
  const read = useOmapiContent(target, OMAPI_CONTENT.architecture, {
    screen: 'architecture',
    item
  })
  const helper = useOmapiBots(target).named(DRAWING_BOT)
  const newDrawing = useNewDrawing(target, read.reload)
  const drawing = read.content?.drawing
  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col">
        {drawing ? null : <OmapiHeader title={omapiScreenLabel(t, 'architecture')} />}
        <RailPageBody>
          <OmapiReadBody read={read}>
            {(architecture) =>
              drawing ? (
                <DrawingEditor
                  key={drawing.id}
                  target={target}
                  drawing={drawing}
                  architecture={architecture}
                  read={read}
                />
              ) : (
                <OmapiEmpty>
                  <div className="flex flex-col items-center gap-3">
                    {t('custom.omapi.noDrawings', 'No drawings')}
                    <Button size="sm" onClick={newDrawing}>
                      {t('custom.omapi.newDrawing', 'New drawing')}
                    </Button>
                  </div>
                </OmapiEmpty>
              )
            }
          </OmapiReadBody>
        </RailPageBody>
      </div>
      {helper ? <OmapiBotPane bot={helper} target={target} /> : null}
    </>
  )
}
