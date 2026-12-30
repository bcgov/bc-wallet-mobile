import useApi from '@/bcsc-theme/api/hooks/useApi'
import { ClientMetadata } from '@/bcsc-theme/api/hooks/useMetadataApi'
import useDataLoader from '@/bcsc-theme/hooks/useDataLoader'
import { CardProcess } from '@/bcsc-theme/state/card-info/card-process'
import { TOKENS, useServices } from '@bifold/core'
import { useNavigation } from '@react-navigation/native'
import { useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from 'react-native'

interface FilterServiceClientsResult {
  serviceClients: ClientMetadata[]
  isLoading: boolean
}

export interface ServiceClientsFilter {
  /**
   * A string to filter service clients by their name (case insensitive, partial match).
   *
   * Note: This filter could be upgraded to support more advanced matching (eg: fuzzy matching, word boundaries, etc.)
   *
   * @example "BC" would match "BC Services Card", "My BC Service", etc.
   * "BC Card" would not match "BC Services Card" because the words are not contiguous.
   */
  partialNameFilter?: string
  /**
   * Filter service clients based on the user's card process type.
   *
   * Note: Explicitly setting this to null will return no services.
   *
   * @see `getCardProcessForCardType` in `card-utils.ts`
   * @example CardProcess.BCSCNonPhoto would filter out services that do not support non-photo cards
   */
  cardProcessFilter?: CardProcess | null
  /**
   * Filter service clients that require a BC Address on file
   */
  requireBCAddressFilter?: boolean
  /**
   * An optional list of service client ref ids to filter by
   * if provided, only service clients with these IDs will be included
   * ie: saved services (bookmarks)
   *
   * A UUID.
   */
  serviceClientIdsFilter?: string[]
  /**
   * The ref ids of the service clients the user has saved (bookmarked).
   *
   * Services without a `service_listing_sort_order` are not meant to be listed, but they are
   * still shown when the user has saved them.
   *
   * A UUID.
   */
  savedServiceClientIds?: string[]
  /**
   * If true, the hook will skip loading service clients and return an empty list.
   */
  disabled?: boolean
}

/**
 * A custom hook to filter service clients based on various criteria such as name,
 * card process, and BC address requirement. Sorted by numeric listing order and name.
 *
 * @param filter - The filter criteria to apply to the service clients.
 * @returns The filtered list of service clients and loading state.
 */
export const useFilterServiceClients = (filter: ServiceClientsFilter): FilterServiceClientsResult => {
  const { metadata } = useApi()
  const navigation = useNavigation()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { t } = useTranslation()

  const filteringDoneRef = useRef(false)

  const {
    data: serviceClients,
    load,
    isReady,
    isLoading,
  } = useDataLoader<ClientMetadata[]>(
    async () => {
      if (filter.disabled) {
        return []
      }

      return metadata.getClientMetadata()
    },
    {
      onError: (error) => {
        logger.error('Error loading services', error as Error)
        filteringDoneRef.current = true
      },
    }
  )

  useEffect(() => {
    load()
  }, [load])

  if (!serviceClients && isReady) {
    Alert.alert(t('Error.Title2033'), t('Error.Message2033'), [
      {
        text: t('Error.OK'),
        onPress: () => {
          navigation.goBack()
        },
      },
    ])
  }

  // Apply filters to the service clients (these filters are memoized to avoid unnecessary recalculations)
  const filteredServiceClients = useMemo(() => {
    if (!serviceClients || filter.cardProcessFilter === null) {
      return []
    }

    // Services without a listing sort order are not meant to appear in the list, unless saved
    const savedIdsSet = new Set(filter.savedServiceClientIds ?? [])
    let serviceClientsCopy = serviceClients.filter(
      (service) => service.service_listing_sort_order != null || savedIdsSet.has(service.client_ref_id)
    )

    if (filter.cardProcessFilter) {
      serviceClientsCopy = serviceClientsCopy.filter((service) =>
        service.allowed_identification_processes.includes(filter.cardProcessFilter!)
      )
    }

    if (filter.requireBCAddressFilter) {
      serviceClientsCopy = serviceClientsCopy.filter((service) => service.bc_address === true)
    }

    if (filter.serviceClientIdsFilter) {
      const idsSet = new Set(filter.serviceClientIdsFilter)
      serviceClientsCopy = serviceClientsCopy.filter((service) => idsSet.has(service.client_ref_id))
    }

    return _sortServiceClients(serviceClientsCopy)
  }, [
    serviceClients,
    filter.cardProcessFilter,
    filter.requireBCAddressFilter,
    filter.serviceClientIdsFilter,
    filter.savedServiceClientIds,
  ])

  const queriedServiceClients = useMemo(() => {
    const newServiceClients = _queryServiceClientsByName(filteredServiceClients, filter.partialNameFilter)

    filteringDoneRef.current = true

    return newServiceClients
  }, [filteredServiceClients, filter])

  return {
    serviceClients: queriedServiceClients,
    isLoading: isLoading || !filteringDoneRef.current,
  }
}

/**
 * Filters the given list of service clients by their name using a case-insensitive partial match.
 *
 * @param serviceClients - The list of service clients to filter.
 * @param query - The partial name to filter by.
 * @returns The filtered list of service clients whose names match the query.
 */
function _queryServiceClientsByName(serviceClients: ClientMetadata[], query?: string): ClientMetadata[] {
  const caseInsensitiveQuery = query?.toLowerCase().trim()

  if (!caseInsensitiveQuery) {
    return serviceClients
  }

  return serviceClients.filter((service) => service.client_name.toLowerCase().includes(caseInsensitiveQuery))
}

/**
 * Sorts the given list of service clients first by their numeric service listing sort order (ascending),
 * and then alphabetically by their name (A-Z) for services with the same sort order.
 *
 * Services without a defined sort order are placed at the end of the list.
 *
 * @param serviceClients - The list of service clients to sort.
 * @returns The sorted list of service clients.
 */
function _sortServiceClients(serviceClients: ClientMetadata[]): ClientMetadata[] {
  return serviceClients.sort((a, b) => {
    const orderA = a.service_listing_sort_order ?? Number.MAX_SAFE_INTEGER
    const orderB = b.service_listing_sort_order ?? Number.MAX_SAFE_INTEGER

    if (orderA !== orderB) {
      return orderA - orderB
    }

    return a.client_name.localeCompare(b.client_name)
  })
}
