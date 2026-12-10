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
 * Opens the modal unless it is already open or nothing on the focused path registers it yet. Open includes
 * covered by a screen opened over it (the help centre): navigating to it then would pop that screen.
 *
 * @param navigation - Navigation whose `getState()` is the phase stack's state.
 * @param modal - The modal route to open.
 */
export const openSystemModal = (navigation: SystemCheckNavigation, modal: BCSCModals): void => {
  // Read the navigation state once so both guards observe the same snapshot
  const state = navigation.getState()
  const isOpen = getFocusedPath(state)
    .at(-1)
    ?.routes.some((route) => route.name === modal)

  if (isOpen || !canShowSystemModal(state, modal)) {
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

const MODALS = new Set<string>(Object.values(BCSCModals))

/**
 * Puts the phase stack's initial route back under the system modals when they are all it has left.
 *
 * A phase swap (auto-lock moves Main to Auth) mounts the next stack on the outgoing stack's state, and React
 * Navigation keeps the routes both register: a system modal that was open becomes the only route, so it has
 * nothing to go back to once its condition clears.
 *
 * @param navigation - Navigation whose `getState()` is the phase stack's state. From outside a screen, that is the
 * container's raw state, which right after a screen's `CommonActions.reset` is the partial state it reset to.
 * @param initialRouteName - The route the phase stack starts on.
 */
export const restoreInitialRoute = (navigation: SystemCheckNavigation, initialRouteName: string): void => {
  const state = navigation.getState()

  // A partial state from a reset has no routeNames, and its routes are the ones the screen chose: nothing to put back
  if (!state?.routeNames?.includes(initialRouteName) || !state.routes.every((route) => MODALS.has(route.name))) {
    return
  }

  // A partial state, so the stack fills in the initial route's key and initial params
  navigation.dispatch({
    type: 'RESET',
    payload: { index: state.routes.length, routes: [{ name: initialRouteName }, ...state.routes] },
    target: state.key,
  })
}
