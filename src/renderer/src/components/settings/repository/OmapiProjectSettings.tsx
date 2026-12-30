import React, { useState } from 'react'
import { toast } from 'sonner'
import { OMAPI_CONTENT } from '#shared/custom/omapi-screen-content'
import { getRepoExecutionHostId } from '#shared/execution-host/execution-host'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import type { Repo } from '#shared/repository/repo-types'
import { SettingsSwitchRow } from '@/components/settings/form-controls/SettingsFormControls'
import { SettingsGroup } from '@/components/settings/section-layout/SettingsGroup'
import { useTranslate } from '@/i18n/use-translate'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { useOmapiHost } from '@/custom/mount/custom-host-features'
import { setProjectManaged } from '@/custom/omapi/managed-projects'
import { omapiSettingsTitle } from '@/components/settings/omapi/omapi-settings-section'
import { useOmapiContent } from '@/custom/omapi/use-omapi-content'

function ManagedSwitch({
  target,
  repo
}: {
  target: RuntimeClientTarget
  repo: Repo
}): React.JSX.Element | null {
  const t = useTranslate()
  const { content, reload } = useOmapiContent(target, OMAPI_CONTENT.settings, {
    screen: 'settings'
  })
  const [busy, setBusy] = useState(false)
  if (!content) {
    return null
  }
  const project = content.projects.find(({ path }) => path === repo.path)
  const managed = project?.managed ?? false
  return (
    <SettingsGroup title={omapiSettingsTitle(t)}>
      <SettingsSwitchRow
        label={t('custom.omapi.managedHere', 'Manage in Omapi')}
        checked={managed}
        disabled={busy}
        onChange={() => {
          setBusy(true)
          setProjectManaged(
            target,
            { path: repo.path, name: project?.name ?? repo.displayName },
            !managed
          )
            .catch((error: unknown) => {
              console.warn('[omapi] saving the settings failed', error)
              toast.error(t('custom.omapi.settingsFailed', "Couldn't save the setting."))
            })
            .finally(() => {
              setBusy(false)
              reload()
            })
        }}
      />
    </SettingsGroup>
  )
}

/** Shown only for a project on the server whose records Omapi reads. */
export function OmapiProjectSettings({ repo }: { repo: Repo }): React.JSX.Element | null {
  const { target } = useOmapiHost()
  return target && getRuntimeTargetHostId(target) === getRepoExecutionHostId(repo) ? (
    <ManagedSwitch target={target} repo={repo} />
  ) : null
}
