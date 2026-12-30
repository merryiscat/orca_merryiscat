import { ListChecks } from 'lucide-react'
import { useOrchestraHostIds } from '@/custom/mount/custom-host-features'
import { useTranslate } from '@/i18n/use-translate'
import type { NotificationSettings } from '#shared/notifications/notification-settings-types'
import { NotificationSettingToggle } from './NotificationSettingToggle'

export function OrchestraReportToggle({
  settings,
  onChange
}: {
  settings: NotificationSettings
  onChange: (updates: Pick<NotificationSettings, 'orchestraReports'>) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  if (useOrchestraHostIds().length === 0) {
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
