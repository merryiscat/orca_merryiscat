import {
  CalendarDays,
  FlaskConical,
  LayoutDashboard,
  MessageSquareText,
  Plug,
  ShieldCheck,
  Workflow,
  type LucideIcon
} from 'lucide-react'
import type { Translate } from '@/i18n/use-translate'
import type { OmapiScreen } from '#shared/custom/omapi-screens'

export const OMAPI_SCREEN_ICON: Record<OmapiScreen, LucideIcon> = {
  dashboard: LayoutDashboard,
  weekly: CalendarDays,
  board: MessageSquareText,
  lab: FlaskConical,
  audit: ShieldCheck,
  architecture: Workflow,
  ports: Plug
}

export function omapiScreenLabel(t: Translate, screen: OmapiScreen): string {
  switch (screen) {
    case 'dashboard':
      return t('custom.omapi.dashboard', 'Dashboard')
    case 'weekly':
      return t('custom.omapi.weekly', 'Weekly report')
    case 'board':
      return t('custom.omapi.board', 'Board')
    case 'lab':
      return t('custom.omapi.lab', 'Lab')
    case 'audit':
      return t('custom.omapi.audit', 'Audit')
    case 'architecture':
      return t('custom.omapi.architecture', 'Architecture maker')
    case 'ports':
      return t('custom.omapi.ports', 'Ports')
  }
}
