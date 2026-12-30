import type React from 'react'
import { OMAPI_CONTENT } from '../../../../../shared/custom/omapi-screen-content'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { RailPageBody } from '@/components/rail-page/RailPage'
import { useTranslate } from '@/i18n/use-translate'
import { OmapiReadBody } from '../OmapiReadState'
import { projectBotName } from '../omapi-bots'
import {
  BulletList,
  OmapiFold,
  OmapiHeader,
  OmapiScroll,
  OmapiTable,
  ProjectLink
} from '../omapi-layout'
import { omapiScreenLabel } from '../omapi-screen-presentation'
import { useOmapiContent } from '../use-omapi-content'

export function AgentsScreen({ target }: { target: RuntimeClientTarget }): React.JSX.Element {
  const t = useTranslate()
  const read = useOmapiContent(target, OMAPI_CONTENT.agents, { screen: 'agents' })
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <OmapiHeader title={omapiScreenLabel(t, 'agents')} />
      <RailPageBody>
        <OmapiReadBody read={read}>
          {({ rows }) => (
            <OmapiScroll>
              <OmapiTable
                columns="grid-cols-[minmax(8rem,14rem)_5rem_minmax(0,1fr)]"
                heads={[
                  t('custom.omapi.agent', 'Agent'),
                  t('custom.omapi.points', 'Points'),
                  t('custom.omapi.learned', 'Learned')
                ]}
                rows={rows.map((row) => ({
                  key: row.path,
                  cells: [
                    <ProjectLink key="agent" path={row.path}>
                      {projectBotName(row)}
                    </ProjectLink>,
                    <span key="points" className="font-medium tabular-nums">
                      {row.points}
                    </span>,
                    <div key="lessons" className="flex flex-col gap-1">
                      {row.lessons[0]}
                      {row.lessons.length > 1 ? (
                        <OmapiFold title={t('custom.omapi.earlierLessons', 'Earlier')}>
                          <BulletList lines={row.lessons.slice(1)} />
                        </OmapiFold>
                      ) : null}
                    </div>
                  ]
                }))}
              />
            </OmapiScroll>
          )}
        </OmapiReadBody>
      </RailPageBody>
    </div>
  )
}
