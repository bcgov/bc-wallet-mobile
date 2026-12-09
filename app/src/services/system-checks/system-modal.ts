import { BCSCModals } from '@/bcsc-theme/types/navigators'
import { NavigationState } from '@react-navigation/native'
import { SystemCheckNavigation } from './system-checks'

/**
 * The navigators on the focused path, outermost first. `getState()` is the mounted phase stack's state,
 * which registers the modal.
 *
 * @param state - The navigation state from `getState()`.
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
 * @param state - The navigation state from `getState()`.
 * @param modal - The modal route to look for.
 * @returns True if the modal is showing.
 */
export const isSystemModalFocused = (state: NavigationState | undefined, modal: BCSCModals): boolean => {
  const leaf = getFocusedPath(state).at(-1)

  return leaf?.routes[leaf.index ?? 0]?.name === modal
}

/**
 * Whether a navigator on the focused path registers the modal, for a modal registered in every phase stack.
 *
 * False on the startup LoadingScreen, which is not a navigator, and while the phase stack is mid-swap:
 * navigating then would log "NAVIGATE ... was not handled by any navigator".
 *
 * @param state - The navigation state from `getState()`.
 * @param modal - The modal route to look for.
 * @returns True if a navigator on the focused path registers the modal route.
 */
export const canShowSystemModal = (state: NavigationState | undefined, modal: BCSCModals): boolean => {
  return getFocusedPath(state).some((navigator) => navigator.routeNames?.includes(modal))
}

/**
 * Opens the modal unless it is already showing or nothing on the focused path registers it yet.
 *
 * @param navigation - Navigation whose `getState()` is the phase stack's state.
 * @param modal - The modal route to open.
 */
export const openSystemModal = (navigation: SystemCheckNavigation, modal: BCSCModals): void => {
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
 * Android back button apart, and a back dispatched from outside the stack (the container's navigation) has none.
 *
 * @param navigation - Navigation whose `getState()` is the phase stack's state.
 * @param modal - The modal route to close.
 */
export const closeSystemModal = (navigation: SystemCheckNavigation, modal: BCSCModals): void => {
  const leaf = getFocusedPath(navigation.getState()).at(-1)
  const focusedRoute = leaf?.routes[leaf.index ?? 0]

  if (!leaf || focusedRoute?.name !== modal || !navigation.canGoBack()) {
    return
  }

  navigation.dispatch({ type: 'GO_BACK', source: focusedRoute.key, target: leaf.key })
}
