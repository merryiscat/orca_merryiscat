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

export type OmapiLocation =
  | { readonly screen: OmapiScreen }
  | { readonly screen: 'room'; readonly project: string }

export function omapiLocationKey(location: OmapiLocation): string {
  return location.screen === 'room' ? `room:${location.project}` : location.screen
}
