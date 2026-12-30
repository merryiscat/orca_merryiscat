import { FolderKanban } from 'lucide-react'
import type { SettingsNavSection } from '@/components/settings/navigation/settings-navigation-types'
import type { Translate } from '@/i18n/use-translate'

export const omapiSettingsTitle = (t: Translate): string => t('custom.omapi.appName', 'Omapi')

export const omapiSettingsDescription = (t: Translate): string =>
  t('custom.omapi.settingsDescription', 'Projects Omapi manages and the usage it leaves.')

export function getOmapiSettingsSection(t: Translate): SettingsNavSection {
  return {
    id: 'omapi',
    title: omapiSettingsTitle(t),
    description: omapiSettingsDescription(t),
    icon: FolderKanban,
    searchEntries: [
      { title: t('custom.omapi.managedProjects', 'Managed projects') },
      { title: t('custom.omapi.reserve', 'Usage scheduled work leaves') }
    ],
    group: 'capabilities'
  }
}
