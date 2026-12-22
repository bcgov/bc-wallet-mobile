import { BCDispatchAction, BCState } from '@/store'
import { IASEnvironment } from '@/utils/environment'
import { useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import {
  selectAppToAppPersonFlowEnabled,
  selectEnvironment,
  selectProxyEnabled,
  selectRemoteLoggingSessionId,
} from './selectors'

/**
 * The developer settings the app keeps itself (IAS environment, ledger proxy, app-to-app person flow and remote
 * logging session), and the only way to change them. Developer mode is a Bifold preference: see `usePreferences`.
 *
 * `updateEnvironment` changes only the setting. BC Services Card switches through `useSwitchEnvironment`, which
 * resets the account and moves the native issuer first. The logger creates its session ID when it starts, so start
 * it before `recordRemoteLoggingSession`, which lets the next launch resume that session.
 *
 * @returns Each setting, and a write for each.
 */
export const useDeveloperSettings = () => {
  const [store, dispatch] = useStore<BCState>()

  const environment = selectEnvironment(store)
  const proxyEnabled = selectProxyEnabled(store)
  const appToAppPersonFlowEnabled = selectAppToAppPersonFlowEnabled(store)
  const remoteLoggingSessionId = selectRemoteLoggingSessionId(store)

  // The reducer keeps BC Services Card's production app on production, whatever is passed; BC Wallet has no such lock
  const updateEnvironment = useCallback(
    (newEnvironment: IASEnvironment) =>
      dispatch({ type: BCDispatchAction.UPDATE_ENVIRONMENT, payload: [newEnvironment] }),
    [dispatch]
  )

  const toggleProxy = useCallback(
    () => dispatch({ type: BCDispatchAction.TOGGLE_PROXY, payload: [!proxyEnabled] }),
    [dispatch, proxyEnabled]
  )

  const toggleAppToAppPersonFlow = useCallback(
    () => dispatch({ type: BCDispatchAction.TOGGLE_APP_TO_APP_PERSON_FLOW, payload: [!appToAppPersonFlowEnabled] }),
    [dispatch, appToAppPersonFlowEnabled]
  )

  const recordRemoteLoggingSession = useCallback(
    (sessionId: number) =>
      dispatch({
        type: BCDispatchAction.REMOTE_DEBUGGING_STATUS_UPDATE,
        payload: [{ enabledAt: new Date(), sessionId }],
      }),
    [dispatch]
  )

  const clearRemoteLoggingSession = useCallback(
    () =>
      dispatch({
        type: BCDispatchAction.REMOTE_DEBUGGING_STATUS_UPDATE,
        payload: [{ enabledAt: undefined, sessionId: undefined }],
      }),
    [dispatch]
  )

  return useMemo(
    () => ({
      environment,
      updateEnvironment,
      proxyEnabled,
      toggleProxy,
      appToAppPersonFlowEnabled,
      toggleAppToAppPersonFlow,
      remoteLoggingSessionId,
      recordRemoteLoggingSession,
      clearRemoteLoggingSession,
    }),
    [
      environment,
      updateEnvironment,
      proxyEnabled,
      toggleProxy,
      appToAppPersonFlowEnabled,
      toggleAppToAppPersonFlow,
      remoteLoggingSessionId,
      recordRemoteLoggingSession,
      clearRemoteLoggingSession,
    ]
  )
}
