import React, { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { OMAPI_CONTENT, type OmapiContent } from '#shared/custom/omapi-screen-content'
import { isLoopbackAddress } from '#shared/network/loopback-address'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import { RailPageBody } from '@/components/rail-page/RailPage'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { useConfirmationDialog } from '@/lib/confirmation/confirmation-dialog-context'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { OmapiReadBody } from '../OmapiReadState'
import {
  OmapiFold,
  OmapiHeader,
  OmapiScroll,
  OmapiSection,
  OmapiTable,
  ProjectLink
} from '../omapi-layout'
import { omapiScreenLabel } from '../omapi-screen-presentation'
import { useOmapiContent } from '../use-omapi-content'

type Service = OmapiContent<'ports'>['services'][number]

const SERVICE_TIMEOUT_MS = 30_000
// A process started or stopped outside the app shows no other sign.
const REREAD_MS = 5_000

/** A host older than this app names its own loopback, some of it no URL at all: `http://::1:3000`. */
function opensElsewhere(address: string): boolean {
  try {
    const { protocol, hostname } = new URL(address)
    return (protocol === 'http:' || protocol === 'https:') && !isLoopbackAddress(hostname)
  } catch {
    return false
  }
}

function CommandButton({ command }: { command: string }): React.JSX.Element {
  const t = useTranslate()
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="xs">
          {t('custom.omapi.command', 'Command')}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96">
        <code className="font-mono text-xs break-all select-text">{command}</code>
      </PopoverContent>
    </Popover>
  )
}

function ServiceActions({
  service,
  target,
  onChanged
}: {
  service: Service
  target: RuntimeClientTarget
  onChanged: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const [busy, setBusy] = useState(false)
  const { id, pid, port, running } = service
  const change = async (): Promise<void> => {
    if (running) {
      const sure = await confirm({
        title: t('custom.omapi.stopPort', 'Stop the process on port {{port}}', { port }),
        subtitle: [service.name, service.label].filter(Boolean).join(' · '),
        confirmLabel: t('custom.omapi.stopConfirm', 'Stop'),
        confirmVariant: 'destructive'
      })
      if (!sure) {
        return
      }
    }
    setBusy(true)
    try {
      await callRuntimeRpc(
        target,
        'custom.omapi.service',
        running && pid !== null ? { id, to: 'stop', pid } : { id, to: 'start' },
        { timeoutMs: SERVICE_TIMEOUT_MS }
      )
    } catch (error) {
      console.warn('[omapi] changing the service failed', error)
      toast.error(
        running
          ? t('custom.omapi.stopFailed', "Couldn't stop the service.")
          : t('custom.omapi.startFailed', "Couldn't start the service.")
      )
    }
    setBusy(false)
    onChanged()
  }
  return (
    <div className="flex justify-end gap-1.5">
      {service.command || running ? (
        <Button
          variant={running ? 'destructive-chip' : 'outline'}
          size="xs"
          disabled={busy || (running && pid === null)}
          onClick={() => void change()}
        >
          {running ? t('custom.omapi.stop', 'Stop') : t('custom.omapi.start', 'Start')}
        </Button>
      ) : null}
      {service.command ? <CommandButton command={service.command} /> : null}
    </div>
  )
}

export function PortsScreen({ target }: { target: RuntimeClientTarget }): React.JSX.Element {
  const t = useTranslate()
  const read = useOmapiContent(
    target,
    OMAPI_CONTENT.ports,
    { screen: 'ports' },
    { rereadMs: REREAD_MS }
  )
  const projectHead = t('custom.omapi.project', 'Project')
  const portHead = t('custom.omapi.port', 'Port')
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <OmapiHeader title={omapiScreenLabel(t, 'ports')} />
      <RailPageBody>
        <OmapiReadBody read={read}>
          {({ services, loose, others }) => (
            <OmapiScroll>
              <OmapiTable
                columns="grid-cols-[minmax(0,1fr)_6rem_minmax(0,1fr)_5rem_11rem]"
                heads={[
                  projectHead,
                  portHead,
                  t('custom.omapi.portUse', 'Use'),
                  t('custom.omapi.state', 'State'),
                  ''
                ]}
                rows={services.map((service) => ({
                  key: service.id,
                  cells: [
                    <ProjectLink key="project" path={service.path}>
                      {service.name}
                    </ProjectLink>,
                    service.running && opensElsewhere(service.url) ? (
                      <Button key="port" variant="link" size="inlineInherit" asChild>
                        <a href={service.url} target="_blank" rel="noreferrer">
                          {service.port}
                          <ExternalLink />
                        </a>
                      </Button>
                    ) : (
                      service.port
                    ),
                    service.label,
                    service.running ? (
                      <span key="state" className="text-status-success">
                        {t('custom.omapi.up', 'Up')}
                      </span>
                    ) : (
                      <span key="state" className="text-muted-foreground">
                        {t('custom.omapi.down', 'Stopped')}
                      </span>
                    ),
                    <ServiceActions
                      key="actions"
                      service={service}
                      target={target}
                      onChanged={read.reload}
                    />
                  ]
                }))}
              />
              {loose.length ? (
                <OmapiSection title={t('custom.omapi.loosePorts', 'Up but not registered')}>
                  <OmapiTable
                    columns="grid-cols-[6rem_minmax(0,12rem)_minmax(0,1fr)]"
                    heads={[
                      portHead,
                      projectHead,
                      t('custom.omapi.runningCommand', 'Running command')
                    ]}
                    rows={loose.map((entry) => ({
                      key: entry.port,
                      cells: [
                        entry.port,
                        <ProjectLink key="project" path={entry.path}>
                          {entry.name}
                        </ProjectLink>,
                        <code key="command" className="font-mono text-xs break-all">
                          {entry.command}
                        </code>
                      ]
                    }))}
                  />
                </OmapiSection>
              ) : null}
              <OmapiFold title={t('custom.omapi.otherPorts', 'Ports other programs use')}>
                <OmapiTable
                  columns="grid-cols-[6rem_minmax(0,1fr)]"
                  rows={others.map((entry) => ({
                    key: entry.port,
                    cells: [entry.port, entry.process]
                  }))}
                />
              </OmapiFold>
            </OmapiScroll>
          )}
        </OmapiReadBody>
      </RailPageBody>
    </div>
  )
}
