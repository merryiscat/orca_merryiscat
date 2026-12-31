import merryApp from './merry-app.json'

// Only the Windows app is ours to install, and it must share nothing with an original Orca beside it.
export const isMerryApp = (platform: NodeJS.Platform = process.platform): boolean =>
  platform === 'win32'

export const MERRY_APP = merryApp

export const isMerryBuild = (version: string): boolean => version.includes('-custom.')

/** Orca keeps its own version inside, since features are switched by it; people see ours, written last. */
export const shownAppVersion = <T extends string | null>(version: T): T | string =>
  version && isMerryBuild(version)
    ? (/-custom\.\d+\.(\d+\.\d+\.\d+)$/.exec(version)?.[1] ?? merryApp.version)
    : version

export const merryReleaseUrl = (version: string): string =>
  `https://github.com/${merryApp.repo}/releases/tag/${merryApp.name}-${shownAppVersion(version)}`

export const MERRY_UPDATE_FEED = `https://github.com/${merryApp.repo}/releases/latest/download`

export const appDisplayName = (): string => (isMerryApp() ? merryApp.name : 'Orca')
