import merryApp from './merry-app.json'

// Only the Windows app is ours to install, and it must share nothing with an original Orca beside it.
export const isMerryApp = (platform: NodeJS.Platform = process.platform): boolean =>
  platform === 'win32'

export const MERRY_APP = merryApp

/** Orca keeps its own version inside, since features are switched by it; people see ours. */
export const shownAppVersion = <T extends string | null>(version: T): T | string =>
  version?.includes('-custom.') ? merryApp.version : version

export const appDisplayName = (): string => (isMerryApp() ? merryApp.name : 'Orca')
