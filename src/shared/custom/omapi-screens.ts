/** Quick-menu order. */
export const OMAPI_SCREENS = [
  'dashboard',
  'weekly',
  'board',
  'lab',
  'audit',
  'architecture',
  'agents',
  'ports'
] as const

export type OmapiScreen = (typeof OMAPI_SCREENS)[number]

export const LAB_KINDS = ['notes', 'principles', 'records'] as const
export type LabKind = (typeof LAB_KINDS)[number]

/** `item` is what is open inside the screen: a report day, an audit, a post, a document, a drawing. */
export type OmapiLocation =
  | {
      readonly screen: OmapiScreen
      /** The lab keeps its researcher here. */
      readonly project?: string
      readonly item?: string
      readonly kind?: LabKind
      readonly page?: number
    }
  | { readonly screen: 'room'; readonly project: string }

export type OmapiReadQuery = {
  screen: OmapiScreen | 'room' | 'projects' | 'settings'
  project?: string
  item?: string
  kind?: LabKind
  page?: number
}

export function omapiLocationKey(location: OmapiLocation | OmapiReadQuery): string {
  const { screen, project, item, kind, page }: OmapiReadQuery = location
  return JSON.stringify([screen, project, item, kind, page])
}
