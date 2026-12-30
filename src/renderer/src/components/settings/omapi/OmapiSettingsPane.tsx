import React, { useState } from 'react'
import { toast } from 'sonner'
import { OMAPI_CONTENT } from '#shared/custom/omapi-screen-content'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import {
  SettingsRow,
  SettingsSwitchRow
} from '@/components/settings/form-controls/SettingsFormControls'
import { SettingsGroup } from '@/components/settings/section-layout/SettingsGroup'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useOmapiHost } from '@/custom/mount/custom-host-features'
import { setProjectManaged } from '@/custom/omapi/managed-projects'
import { OmapiEmpty, OmapiReadBody } from '@/custom/omapi/OmapiReadState'
import { OmapiSelect } from '@/custom/omapi/OmapiSelect'
import { useOmapiContent } from '@/custom/omapi/use-omapi-content'
import { OmapiScheduleSettings } from './OmapiScheduleSettings'

const RESERVES = [0, 10, 20, 30, 40, 50]

function HostSettings({ target }: { target: RuntimeClientTarget }): React.JSX.Element {
  const t = useTranslate()
  const read = useOmapiContent(target, OMAPI_CONTENT.settings, { screen: 'settings' })
  const [busy, setBusy] = useState(false)
  const save = (saving: Promise<unknown>): void => {
    setBusy(true)
    saving
      .catch((error: unknown) => {
        console.warn('[omapi] saving the settings failed', error)
        toast.error(t('custom.omapi.settingsFailed', "Couldn't save the setting."))
      })
      .finally(() => {
        setBusy(false)
        read.reload()
      })
  }
  return (
    <OmapiReadBody read={read}>
      {({ projects, reserve, jobs, talkMinutes }) => (
        <div className="space-y-8">
          <SettingsGroup title={t('custom.omapi.managedProjects', 'Managed projects')}>
            {projects.map(({ path, name, managed }) => (
              <SettingsSwitchRow
                key={path}
                label={name}
                checked={managed}
                disabled={busy}
                onChange={() => save(setProjectManaged(target, { path, name }, !managed))}
              />
            ))}
          </SettingsGroup>
          <SettingsGroup title={t('custom.omapi.reserve', 'Usage scheduled work leaves')}>
            {(
              [
                { limit: 'session', label: t('custom.omapi.sessionLimit', '5-hour limit') },
                { limit: 'weekly', label: t('custom.omapi.weeklyLimit', 'Weekly limit') }
              ] as const
            ).map(({ limit, label }) => (
              <SettingsRow
                key={limit}
                label={label}
                control={
                  <OmapiSelect
                    label={label}
                    value={String(reserve[limit])}
                    options={[...new Set([...RESERVES, reserve[limit]])]
                      .toSorted((a, b) => a - b)
                      .map((percent) => ({ value: String(percent), label: `${percent}%` }))}
                    onChange={(percent) =>
                      save(
                        callRuntimeRpc(target, 'custom.omapi.settings.save', {
                          reserve: { ...reserve, [limit]: Number(percent) }
                        })
                      )
                    }
                  />
                }
              />
            ))}
          </SettingsGroup>
          <OmapiScheduleSettings
            jobs={jobs}
            talkMinutes={talkMinutes}
            onSave={(change) => save(callRuntimeRpc(target, 'custom.omapi.settings.save', change))}
          />
        </div>
      )}
    </OmapiReadBody>
  )
}

export function OmapiSettingsPane(): React.JSX.Element | null {
  const t = useTranslate()
  const { target, absent } = useOmapiHost()
  if (target) {
    return <HostSettings target={target} />
  }
  return absent ? <OmapiEmpty>{t('custom.omapi.noHost', 'No server with Omapi')}</OmapiEmpty> : null
}
