import { BCState } from '@/store'
import { selectAccount } from '../account/selectors'
import { selectAppSecurity } from '../app-security/selectors'
import { getRootPhase, RootPhase, RootPhaseFacts } from './root-phase'

/**
 * The facts the store does not hold: startup readiness, a required app update and the verify routing, all
 * decided in the root's ViewModel.
 */
export type RootPhaseRoutingFacts = Pick<
  RootPhaseFacts,
  'appReady' | 'awaitingStatusForResume' | 'updateRequired' | 'showVerifyStack'
>

/** Reads the root phase rule's inputs from the store; `routing` carries the ones the store does not hold. */
export const selectRootPhase = (state: BCState, routing: RootPhaseRoutingFacts): RootPhase =>
  getRootPhase({
    appReady: routing.appReady,
    awaitingStatusForResume: routing.awaitingStatusForResume,
    updateRequired: routing.updateRequired,
    hasAccount: selectAccount(state).hasAccount,
    didAuthenticate: selectAppSecurity(state).didAuthenticate,
    sessionRecoveryRequired: state.bcscSecure.sessionRecoveryRequired,
    showVerifyStack: routing.showVerifyStack,
  })
