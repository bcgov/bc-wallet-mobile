import { BCSCStacks, BCSCSystemModalParams } from '@/bcsc-theme/types/navigators'
import { NavigationState } from '@react-navigation/native'
import { SystemCheckNavigation } from './system-checks'

/**
 * The navigators on the focused path, outermost first. `getState()` is the root navigator's state,
 * and the modal is registered in the phase stack nested under it.
 *
 * @param state - The root navigation state.
 * @returns The focused navigator states, root first.
 */
const getFocusedPath = (state: NavigationState | undefined): NavigationState[] => {
  const path: NavigationState[] = []

  for (let current: NavigationState | undefined = state; current; ) {
    path.push(current)
    current = current.routes[current.index ?? 0]?.state as NavigationState | undefined
  }

  return path
}

/**
 * Whether the modal is the focused route of the innermost navigator on the focused path.
 *
 * @param state - The root navigation state.
 * @param modal - The modal route to look for.
 * @returns True if the modal is showing.
 */
export const isSystemModalFocused = (
  state: NavigationState | undefined,
  modal: keyof BCSCSystemModalParams
): boolean => {
  const leaf = getFocusedPath(state).at(-1)

  return leaf?.routes[leaf.index ?? 0]?.name === modal
}

// The root's phase routes; each phase stack registers the app-wide system modals
const PHASE_STACKS = new Set<string>([BCSCStacks.Onboarding, BCSCStacks.Auth, BCSCStacks.Verify, BCSCStacks.Main])

/**
 * Whether a navigator on the focused path registers the modal, for a modal registered in every phase stack.
 *
 * A phase stack's state stays out of the root's until something navigates in it, so a stack that has only
 * mounted is known by its route name. False while the root navigator shows its startup Loading route, which
 * registers no modals: navigating then would log "NAVIGATE ... was not handled by any navigator".
 *
 * @param state - The root navigation state.
 * @param modal - The modal route to look for.
 * @returns True if a navigator on the focused path registers the modal route.
 */
export const canShowSystemModal = (state: NavigationState | undefined, modal: keyof BCSCSystemModalParams): boolean => {
  const path = getFocusedPath(state)
  if (path.some((navigator) => navigator.routeNames?.includes(modal))) {
    return true
  }

  const leaf = path.at(-1)
  const focusedRoute = leaf?.routes[leaf.index ?? 0]

  return Boolean(focusedRoute && !focusedRoute.state && PHASE_STACKS.has(focusedRoute.name))
}

/**
 * Opens the modal unless it is already showing or nothing on the focused path registers it yet.
 *
 * @param navigation - Navigation whose `getState()` is the root navigator's state.
 * @param modal - The modal route to open.
 */
export const openSystemModal = (navigation: SystemCheckNavigation, modal: keyof BCSCSystemModalParams): void => {
  // Read the navigation state once so both guards observe the same snapshot
  const state = navigation.getState()

  if (isSystemModalFocused(state, modal) || !canShowSystemModal(state, modal)) {
    return
  }

  navigation.navigate(modal)
}

/**
 * Closes the modal if it is the screen showing.
 *
 * The back names the modal as its source: `SystemModal` blocks a back without one, which is how it tells the
 * Android back button apart, and a back dispatched from outside the stack (the root's navigation) has none.
 *
 * @param navigation - Navigation whose `getState()` is the root navigator's state.
 * @param modal - The modal route to close.
 */
export const closeSystemModal = (navigation: SystemCheckNavigation, modal: keyof BCSCSystemModalParams): void => {
  const leaf = getFocusedPath(navigation.getState()).at(-1)
  const focusedRoute = leaf?.routes[leaf.index ?? 0]

  if (!leaf || focusedRoute?.name !== modal || !navigation.canGoBack()) {
    return
  }

  navigation.dispatch({ type: 'GO_BACK', source: focusedRoute.key, target: leaf.key })
}
