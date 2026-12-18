import { BCDispatchAction, BCState } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import { selectAppInstall } from './selectors'

/**
 * The install details (install ID, build history and registered build), and the only way to update them.
 * They survive an app reset, except the registered build, which a reset account registers again.
 *
 * @returns The install details; `updateInstallId` to save a new install ID; and `registerCurrentBuild` to record
 *   the running build as the one registered with IAS.
 */
export const useAppInstall = () => {
  const [store, dispatch] = useStore<BCState>()
  const { installId, buildHistory, registeredBuild } = selectAppInstall(store)

  const updateInstallId = useCallback(
    (id: string) => {
      dispatch({ type: BCDispatchAction.SET_INSTALL_ID, payload: [id] })
    },
    [dispatch]
  )

  const registerCurrentBuild = useCallback(() => {
    dispatch({ type: BCDispatchAction.SET_REGISTERED_BUILD })
  }, [dispatch])

  return useMemo(
    () => ({
      installId,
      buildHistory,
      registeredBuild,
      updateInstallId,
      registerCurrentBuild,
    }),
    [installId, buildHistory, registeredBuild, updateInstallId, registerCurrentBuild]
  )
}
