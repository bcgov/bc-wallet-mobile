import { AbstractBifoldLogger } from '@bifold/core'
import { getSavedServices } from 'react-native-bcsc-core'

// The flags that indicate which native data has been loaded into the store
export type NativeDataFlag = 'SavedServices'

// The current state of the store before merging with the native data
interface CurrentState {
  mergedNativeFlags: NativeDataFlag[]
  savedServices: string[]
}

/**
 * Imports data saved by the previous native app into the store state, once per flag.
 * Flags already in `mergedFlags` are skipped; a failed read leaves its flag unset so it is retried next launch.
 *
 * NOTE: Mutates `state`.
 *
 * @param state The persisted BCSC state to import into; fields missing on older installs are initialized.
 * @param logger Logger for failed native reads.
 * @returns Whether any data was imported, meaning `state` changed and should be persisted.
 */
export async function importNativeData(state: CurrentState, logger: AbstractBifoldLogger): Promise<boolean> {
  let imported = false

  state.mergedNativeFlags ??= []

  const [savedServices] = await Promise.all([loadNativeSavedServices(state.mergedNativeFlags, logger)])

  if (savedServices) {
    imported = true
    state.mergedNativeFlags.push('SavedServices')
    state.savedServices = savedServices
  }

  state.mergedNativeFlags = [...new Set(state.mergedNativeFlags)] // deduplicate

  return imported
}

/**
 * Reads the previous native app's saved services and returns the client ref IDs of the bookmarked ones.
 *
 * @param mergedFlags Flags already imported; returns `null` without reading when `SavedServices` is among them.
 * @param logger Logger for a failed native read.
 * @returns The bookmarked client ref IDs, or `null` when already imported or the read failed.
 */
async function loadNativeSavedServices(
  mergedFlags: NativeDataFlag[],
  logger: AbstractBifoldLogger
): Promise<string[] | null> {
  if (mergedFlags.includes('SavedServices')) {
    return null
  }

  try {
    const savedServices = await getSavedServices()
    // zod schema
    return savedServices.filter((service) => service.bookmarked).map((service) => service.clientRefId)
  } catch (error) {
    logger.error('[loadNativeSavedServices] Failed to load native saved services', error as Error)
    return null
  }
}
