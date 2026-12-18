import { useContext } from 'react'
import BCSCApiClient from '../api/client'
import { BCSCApiClientContext } from '../contexts/BCSCApiClientContext'

/**
 * The API client, for a caller that cannot work without one. It throws instead of returning null: its
 * callers read the client as they render, and have nothing to show without it.
 *
 * A screen never gets to make it throw. While the client is missing the root stack shows its loading
 * route, and it enters that route without an animation, so every screen unmounts in the render that
 * takes the client away. `RootStack.phase-cut.test.tsx` pins that. Code mounted outside the root's
 * routes, or before the client exists, reads {@link useBCSCApiClientState} instead.
 *
 * @returns The configured API client.
 * @throws Error outside `BCSCApiClientProvider`, when the client failed to configure, and until it is ready.
 */
export const useBCSCApiClient = (): BCSCApiClient => {
  const context = useContext(BCSCApiClientContext)

  if (!context) {
    throw new Error('useBCSCApiClient must be used within a BCSCApiClientProvider')
  }

  if (context.error) {
    throw new Error(`BCSC client error: ${context.error}`)
  }

  if (!context.client || !context.isClientReady) {
    throw new Error('BCSC client not ready. Make sure BCSCApiClientProvider is properly configured.')
  }

  return context.client
}

// Hook that doesn't throw, useful for checking readiness state
// Returns a default "not ready" state if used outside the provider (e.g., during provider initialization)
export const useBCSCApiClientState = () => {
  const context = useContext(BCSCApiClientContext)

  if (!context) {
    // Return a default state instead of throwing
    // This allows hooks like useSecureActions to be used during BCSCApiClientProvider initialization
    return {
      client: null,
      isClientReady: false,
      error: null,
    }
  }

  return context
}
