import { ListChecks } from 'lucide-react'
import { useOrchestraHostIds } from '@/custom/mount/custom-host-features'
import { useTranslate } from '@/i18n/use-translate'
import type { HostNotificationSettings } from '#shared/notifications/notification-settings-types'
import { NotificationSettingToggle } from './NotificationSettingToggle'

export function OrchestraReportToggle({
  settings,
  onChange
}: {
  settings: HostNotificationSettings
  onChange: (updates: { orchestraReports: boolean }) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  // A server without the custom files does not report this switch.
  if (useOrchestraHostIds().length === 0 || settings.orchestraReports === undefined) {
    return null
  }
  return (
    <NotificationSettingToggle
      icon={<ListChecks className="size-4" />}
      label={t('custom.orchestra.reportAlert', 'Orchestra final report')}
      description={t(
        'custom.orchestra.reportAlertDescription',
        'Everything handed to an orchestra is over.'
      )}
      checked={settings.orchestraReports}
      disabled={!settings.enabled}
      onToggle={() => onChange({ orchestraReports: !settings.orchestraReports })}
    />
  )
}
