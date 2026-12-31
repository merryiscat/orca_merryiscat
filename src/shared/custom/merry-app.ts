import merryApp from './merry-app.json'

// Only the Windows app is ours to install, and it must share nothing with an original Orca beside it.
export const isMerryApp = (platform: NodeJS.Platform = process.platform): boolean =>
  platform === 'win32'

export const MERRY_APP = merryApp

export const appDisplayName = (): string => (isMerryApp() ? merryApp.name : 'Orca')
