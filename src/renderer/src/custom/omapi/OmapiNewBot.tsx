import React, { useState } from 'react'
import type { OmapiLocation } from '#shared/custom/omapi-screens'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import { NewBotDialog } from '@/components/bots/create/NewBotDialog'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { appStoreActions } from '@/store/actions'

export function OmapiNewBot({
  target,
  name,
  projectId,
  back
}: {
  target: RuntimeClientTarget
  name: string
  projectId?: string
  /** Making a bot opens its page; this is where the person was. */
  back: OmapiLocation
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm">
      <p className="text-muted-foreground">{t('custom.omapi.noBot', 'No bot')}</p>
      <Button size="sm" onClick={() => setOpen(true)}>
        {t('custom.omapi.makeBot', 'Make {{name}}', { name })}
      </Button>
      {open ? (
        <NewBotDialog
          open
          onOpenChange={setOpen}
          onCreated={() => {
            appStoreActions.openOmapiPage(back)
            // The saved schedule hangs on the PM bot, so it starts once the bot exists.
            callRuntimeRpc(target, 'custom.omapi.settings.save', {}).catch((error: unknown) =>
              console.warn('[omapi] could not set the scheduled work', error)
            )
          }}
          initialName={name}
          initialProjectId={projectId}
          hosts={[getRuntimeTargetHostId(target)]}
        />
      ) : null}
    </div>
  )
}
