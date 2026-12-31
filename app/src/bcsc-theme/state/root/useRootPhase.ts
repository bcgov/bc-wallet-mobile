import { BCState } from '@/store'
import { useStore } from '@bifold/core'
import { useMemo } from 'react'
import { RootPhase } from './root-phase'
import { RootPhaseRoutingFacts, selectRootPhase } from './selectors'

/**
 * The phase the app is in, re-derived when the store or the routing facts change and never stored.
 *
 * @param routing - Startup readiness, a required app update, a lost registration and the verify routing, from the
 * root's ViewModel.
 * @returns The phase whose route the root registers.
 */
export const useRootPhase = ({
  appReady,
  awaitingStatus,
  updateRequired,
  registrationLost,
  showVerifyStack,
}: RootPhaseRoutingFacts): RootPhase => {
  const [store] = useStore<BCState>()

  return useMemo(
    () => selectRootPhase(store, { appReady, awaitingStatus, updateRequired, registrationLost, showVerifyStack }),
    [store, appReady, awaitingStatus, updateRequired, registrationLost, showVerifyStack]
  )
}
