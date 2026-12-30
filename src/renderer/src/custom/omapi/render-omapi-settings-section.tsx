import type React from 'react'
import type { SettingsRenderContext } from '@/components/settings/page/settings-render-context'
import { SettingsSection } from '@/components/settings/section-layout/SettingsSection'
import type { Translate } from '@/i18n/use-translate'
import { OmapiSettingsPane } from './OmapiSettingsPane'
import { omapiSettingsDescription, omapiSettingsTitle } from './omapi-settings-section'

export function renderOmapiSettingsSection(
  { navigation, view }: SettingsRenderContext,
  t: Translate
): React.JSX.Element {
  return (
    <SettingsSection
      id="omapi"
      title={omapiSettingsTitle(t)}
      description={omapiSettingsDescription(t)}
      searchEntries={navigation.getSectionSearchEntries('omapi')}
    >
      {view.isSectionMounted('omapi') ? <OmapiSettingsPane /> : null}
    </SettingsSection>
  )
}
