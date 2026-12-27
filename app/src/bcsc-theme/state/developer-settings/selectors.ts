import { BCState } from '@/store'
import { IASEnvironment } from '@/utils/environment'

/**
 * Selects the IAS environment the app talks to. Older builds saved it under other names (`Prod (id)`), so compare
 * environments by `iasApiBaseUrl`, not by name.
 */
export const selectEnvironment = (state: BCState): IASEnvironment => state.developer.environment

/**
 * Selects whether the agent reads the ledgers through the VDR proxy.
 */
export const selectProxyEnabled = (state: BCState): boolean => state.developer.enableProxy

/**
 * Selects whether BC Wallet may request the person credential through the BC Services Card app, not the browser.
 */
export const selectAppToAppPersonFlowEnabled = (state: BCState): boolean => state.developer.enableAppToAppPersonFlow

/**
 * Selects the remote logging session to quote in problem reports. The logger stops by itself after a while, but
 * this stays until logging is turned off.
 */
export const selectRemoteLoggingSessionId = (state: BCState): number | undefined =>
  state.developer.remoteDebugging.sessionId
