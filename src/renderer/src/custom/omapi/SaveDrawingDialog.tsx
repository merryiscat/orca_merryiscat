import React, { useState } from 'react'
import { toast } from 'sonner'
import type { OmapiContent } from '../../../../shared/custom/omapi-screen-content'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { DialogCancel, DialogError } from '@/components/ui/dialog-parts'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { sendUpload } from './drawing-saver'
import { OmapiSelect } from './OmapiSelect'

type Drawing = NonNullable<OmapiContent<'architecture'>['drawing']>
type Stage = 'plan' | 'design'

const exportPath = (stage: Stage, name: string): string => `docs/arch/${stage}/${name}.png`

async function exportDrawing(
  target: RuntimeClientTarget,
  png: () => Promise<string | null>,
  place: { id: string; project: string; stage: Stage; name: string }
): Promise<{ path: string } | 'empty' | 'taken' | 'failed'> {
  try {
    const base64 = await png()
    return base64
      ? await callRuntimeRpc(
          target,
          'custom.omapi.arch.export',
          { ...place, upload: await sendUpload(target, base64) },
          { timeoutMs: 30_000 }
        )
      : 'empty'
  } catch (error) {
    console.warn('[omapi] saving the drawing to the project failed', error)
    return String(error).includes('name_taken') ? 'taken' : 'failed'
  }
}

export function SaveDrawingDialog({
  target,
  drawing,
  projects,
  png,
  onClose
}: {
  target: RuntimeClientTarget
  drawing: Drawing
  projects: OmapiContent<'architecture'>['projects']
  png: () => Promise<string | null>
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [project, setProject] = useState(drawing.project)
  const [stage, setStage] = useState<Stage>('design')
  const [name, setName] = useState(drawing.title)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const got = await exportDrawing(target, png, {
      id: drawing.id,
      project,
      stage,
      name: name.trim()
    })
    setBusy(false)
    if (typeof got === 'object') {
      toast.success(t('custom.omapi.drawingExported', 'Saved {{path}}', got))
      onClose()
      return
    }
    setError(
      got === 'empty'
        ? t('custom.omapi.drawingEmpty', 'The drawing is empty.')
        : got === 'taken'
          ? t('custom.omapi.drawingNameTaken', 'Another file already has this name.')
          : t('custom.omapi.exportFailed', "Couldn't save it to the project.")
    )
  }
  const rows = [
    {
      label: t('custom.omapi.project', 'Project'),
      control: (
        <OmapiSelect
          label={t('custom.omapi.project', 'Project')}
          value={project}
          options={projects.map((entry) => ({ value: entry.path, label: entry.name }))}
          onChange={setProject}
        />
      )
    },
    {
      label: t('custom.omapi.stage', 'Stage'),
      control: (
        <OmapiSelect
          label={t('custom.omapi.stage', 'Stage')}
          value={stage}
          options={[
            { value: 'plan', label: t('custom.omapi.stagePlan', 'Planning') },
            { value: 'design', label: t('custom.omapi.stageDesign', 'Design') }
          ]}
          onChange={(next) => setStage(next === 'plan' ? 'plan' : 'design')}
        />
      )
    },
    {
      label: t('custom.omapi.name', 'Name'),
      control: (
        <Input
          aria-label={t('custom.omapi.name', 'Name')}
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      )
    }
  ]
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('custom.omapi.exportDrawing', 'Save as deliverable')}</DialogTitle>
          <DialogDescription className="break-all">
            {exportPath(stage, name.trim())}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          {rows.map(({ label, control }) => (
            <div key={label} className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-3">
              <span className="text-sm text-muted-foreground">{label}</span>
              {control}
            </div>
          ))}
          {error ? <DialogError>{error}</DialogError> : null}
          <DialogFooter>
            <DialogCancel disabled={busy} />
            <Button type="submit" disabled={busy || !name.trim() || !project}>
              {t('custom.omapi.save', 'Save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
