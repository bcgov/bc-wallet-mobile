import { AbstractBifoldLogger, BifoldLogger } from '@bifold/core'
import { getSavedServices, NativeSavedService } from 'react-native-bcsc-core'

// The flags that indicate which native data has been loaded into the store
export type LoadedNativeFlag = 'savedServices'
type LoadResult<TResult> = { status: 'loaded'; value: TResult } | { status: 'failed' } | { status: 'skipped' }

// The current state of the store before merging with the native data
interface CurrentState {
  loadedNativeFlags: LoadedNativeFlag[]
  savedServices: string[]
}

export async function loadLegacyNativeData(
  state: Partial<CurrentState>,
  logger: AbstractBifoldLogger
): Promise<boolean> {
  // Older versions of the app will not have these properties yet
  state.loadedNativeFlags ??= []
  state.savedServices ??= []

  const [savedServicesResult] = await Promise.all([
    loadFlag('savedServices', state.loadedNativeFlags, getSavedServices, logger),
  ])

  let loaded = false
  if (savedServicesResult.status === 'loaded') {
    loaded = true
    state.loadedNativeFlags.push('savedServices')
    state.savedServices = transformSavedServices(savedServicesResult.value)
  }

  // Deduplicate the loadedNativeFlags
  state.loadedNativeFlags = [...new Set(state.loadedNativeFlags)]

  return loaded
}

async function loadFlag<TResult>(
  flag: LoadedNativeFlag,
  migratedFlags: LoadedNativeFlag[],
  load: () => Promise<TResult>,
  logger: BifoldLogger
): Promise<LoadResult<TResult>> {
  if (migratedFlags.includes(flag)) {
    return { status: 'skipped' }
  }

  try {
    const data = await load()

    return { status: 'loaded', value: data }
  } catch {
    logger.warn(`[exportLegacyNativeData] Failed to load legacy data for flag: ${flag}`)
    return { status: 'failed' }
  }
}

// Store entries come first; the native services fill in what's missing
function transformSavedServices(nativeSavedServices: NativeSavedService[]): string[] {
  const bookmarkedServices = nativeSavedServices
    .filter((service) => service.bookmarked)
    .map((service) => service.clientRefId)

  return bookmarkedServices
}
