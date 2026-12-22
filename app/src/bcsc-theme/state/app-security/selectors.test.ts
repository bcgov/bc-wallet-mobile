import { BCSCSecureState, BCState, initialState } from '@/store'
import { AccountSecurityMethod } from 'react-native-bcsc-core'
import { SecurityMethod } from './security-method'
import { selectAppSecurity } from './selectors'

const stateWith = (bcscSecure: Partial<BCSCSecureState>, didAuthenticate: boolean): BCState => ({
  ...initialState,
  bcscSecure: { ...initialState.bcscSecure, ...bcscSecure },
  authentication: { didAuthenticate },
})

describe('selectAppSecurity', () => {
  it('reads the security method as the app enum, the wallet key and whether the user has unlocked', () => {
    const appSecurity = selectAppSecurity(
      stateWith({ securityMethod: AccountSecurityMethod.PinWithDeviceAuth, walletKey: 'wallet-key' }, true)
    )

    expect(appSecurity).toEqual({
      securityMethod: SecurityMethod.PinWithDeviceAuth,
      walletKey: 'wallet-key',
      didAuthenticate: true,
    })
  })

  it('reads no security method and no wallet key while the app is locked', () => {
    const appSecurity = selectAppSecurity(stateWith({ securityMethod: undefined, walletKey: undefined }, false))

    expect(appSecurity).toEqual({ securityMethod: undefined, walletKey: undefined, didAuthenticate: false })
  })
})
