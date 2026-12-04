import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { BCState } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import { selectSavedServices } from './selectors'

/**
 * Single source of truth for the user's saved (bookmarked) services.
 * Acts as the authoritative source for reading and writing the saved services list.
 *
 * @returns The saved service IDs and helpers to check and toggle a bookmark for a service.
 */
export const useSavedServices = () => {
  const [store] = useStore<BCState>()
  const { updateSavedService } = useSecureActions()

  const isBookmarked = useCallback((clientRefId: string) => selectSavedServices(store).includes(clientRefId), [store])

  const toggleBookmark = useCallback(
    (clientRefId: string) => {
      void updateSavedService(clientRefId, !selectSavedServices(store).includes(clientRefId))
    },
    [store, updateSavedService]
  )

  return useMemo(
    () => ({
      toggleBookmark,
      isBookmarked,
      savedServices: selectSavedServices(store),
    }),
    [isBookmarked, store, toggleBookmark]
  )
}
