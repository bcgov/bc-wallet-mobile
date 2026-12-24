import { Mode } from '@/constants'
import { useCrashReporting } from '@/hooks/useCrashReporting'
import { BCState } from '@/store'
import BCSCRootStack from '@bcsc-theme/navigators/RootStack'
import { RootStack as BCWalletRootStack, useStore } from '@bifold/core'
import NonProdOverlay from './bcsc-theme/components/NonProdOverlay'
import { BCSCApiClientProvider } from './bcsc-theme/contexts/BCSCApiClientContext'
import { BCSCLoadingProvider } from './bcsc-theme/contexts/BCSCLoadingContext'
import { BCSCStackProvider } from './bcsc-theme/contexts/BCSCStackContext'
import { ServerStatusProvider } from './bcsc-theme/contexts/ServerStatusContext'

const Root: React.FC = () => {
  const [store] = useStore<BCState>()
  useCrashReporting()

  // TODO (al): Remove this check once BC Wallet is decommissioned
  return store.mode === Mode.BCSC ? (
    <BCSCStackProvider>
      <BCSCApiClientProvider>
        <ServerStatusProvider>
          <NonProdOverlay>
            <BCSCLoadingProvider>
              <BCSCRootStack />
            </BCSCLoadingProvider>
          </NonProdOverlay>
        </ServerStatusProvider>
      </BCSCApiClientProvider>
    </BCSCStackProvider>
  ) : (
    <BCWalletRootStack />
  )
}

export default Root
