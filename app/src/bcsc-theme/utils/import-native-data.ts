import { AbstractBifoldLogger } from '@bifold/core'
import { getSavedServices } from 'react-native-bcsc-core'
import z from 'zod'

// The flags that indicate which native data has been loaded into the store
export type NativeDataFlag = 'SavedServices'

// The current state of the store before merging with the native data
interface CurrentState {
  mergedNativeFlags: NativeDataFlag[]
  savedServices: string[]
}

/**
 * Imports data saved by the previous native app into the store state, once per flag.
 * Flags already in `mergedNativeFlags` are skipped; a failed read leaves its flag unset so it is retried next launch.
 *
 * NOTE: Mutates `state`.
 *
 * @param state The persisted BCSC state to import into; fields missing on older installs are initialized.
 * @param logger Logger for failed native reads.
 * @returns Whether any data was imported, meaning `state` changed and should be persisted.
 */
export async function importNativeData(state: CurrentState, logger: AbstractBifoldLogger): Promise<boolean> {
  const mergedFlags = new Set(state.mergedNativeFlags ?? [])
  const initialSize = mergedFlags.size

  if (!mergedFlags.has('SavedServices')) {
    const savedServices = await loadNativeSavedServices(logger)
    if (savedServices) {
      mergedFlags.add('SavedServices')
      state.savedServices = savedServices
    }
  }

  state.mergedNativeFlags = Array.from(mergedFlags)

  return mergedFlags.size > initialSize
}

/**
 * Validates the native saved services one entry at a time, keeping the valid ones.
 * A single malformed entry is skipped rather than failing the whole list.
 * A response that isn't an array still fails.
 */
const NativeSavedServicesSchema = z.array(z.unknown()).transform((arr) =>
  arr.flatMap((service) => {
    const result = z
      .object({
        clientRefId: z.string().nonempty(),
        bookmarked: z.boolean(),
      })
      .safeParse(service)
    return result.success ? [result.data] : []
  })
)

/**
 * Reads the previous native app's saved services and returns the client ref IDs of the bookmarked ones.
 *
 * @param logger Logger for a failed native read.
 * @returns The bookmarked client ref IDs, or `null` when already imported or the read failed.
 */
export async function loadNativeSavedServices(logger: AbstractBifoldLogger): Promise<string[] | null> {
  try {
    const savedServices = await getSavedServices()
    const parsed = NativeSavedServicesSchema.parse(savedServices)
    return parsed.filter((service) => service.bookmarked).map((service) => service.clientRefId)
  } catch (error) {
    logger.error('[loadNativeSavedServices] Failed to load native saved services', error as Error)
    return null
  }
}
