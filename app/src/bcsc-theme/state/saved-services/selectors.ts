import { BCState } from '@/store'

/**
 * Selects the saved services from the state.
 */
export const selectSavedServices = (state: BCState): string[] => state.bcscSecure.savedServices
