import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { BCState } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'

/**
 * Single source of truth for the user's saved (bookmarked) services.
 * Acts as the authoritative source for reading and writing the saved services list.
 *
 * @returns The saved service IDs and helpers to check and toggle a bookmark for a service.
 */
export const useSavedServices = () => {
  const [store] = useStore<BCState>()
  const { updateSavedService } = useSecureActions()
  const savedServices = store.bcscSecure.savedServices

  /**
   * Check if a service is bookmarked based on its ID.
   *
   * @param clientRefId - The ID of the service to check.
   */
  const isBookmarked = useCallback((clientRefId: string) => savedServices.includes(clientRefId), [savedServices])

  /**
   * Toggle the saved service bookmark for a given service ID.
   *
   * @param clientRefId - The ID of the service to toggle the bookmark for.
   */
  const toggleBookmark = useCallback(
    (clientRefId: string) => {
      void updateSavedService(clientRefId, !savedServices.includes(clientRefId))
    },
    [savedServices, updateSavedService]
  )

  return useMemo(
    () => ({
      toggleBookmark,
      isBookmarked,
      savedServices,
    }),
    [isBookmarked, savedServices, toggleBookmark]
  )
}
