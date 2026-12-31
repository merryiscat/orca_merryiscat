// Apart from merry-app.ts, which size-capped worker bundles load.
import { getReleaseNotesUrlForVersion as originalNotesUrl } from '../updater/release-channel'
import { MERRY_APP } from './merry-app'

export const isMerryBuild = (version: string): boolean => version.includes('-custom.')

/** Orca keeps its own version inside, since features are switched by it; people see ours, written last. */
export const shownAppVersion = <T extends string | null>(version: T): T | string =>
  version && isMerryBuild(version)
    ? (/-custom\.\d+\.(\d+\.\d+\.\d+)$/.exec(version)?.[1] ?? MERRY_APP.version)
    : version

export const getReleaseNotesUrlForVersion = (version: string | null): string =>
  version && isMerryBuild(version)
    ? `https://github.com/${MERRY_APP.repo}/releases/tag/${MERRY_APP.name}-${shownAppVersion(version)}`
    : originalNotesUrl(version)

export const MERRY_UPDATE_FEED = `https://github.com/${MERRY_APP.repo}/releases/latest/download`
