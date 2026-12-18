import { BCState } from '@/store'
import { AppBuild } from '@/utils/app-build'

/** What the app knows about this install. It belongs to the install, not the account. */
export interface AppInstall {
  /** Identifies this install in problem reports and logs; set on the first launch. */
  installId?: string
  /** The builds this install has run, newest first. */
  buildHistory: AppBuild[]
  /** The build last registered with IAS, set after a successful registration update. */
  registeredBuild?: AppBuild
}

/**
 * Reads the install details where no hook can run. Components read them through `useAppInstall`.
 *
 * @param state - The store, or a snapshot of it.
 * @returns The install details; the build history is empty when no build has been recorded.
 */
export const selectAppInstall = (state: BCState): AppInstall => {
  const { installId, appBuildHistory, registeredBuild } = state.bcsc
  return { installId, buildHistory: appBuildHistory ?? [], registeredBuild }
}
