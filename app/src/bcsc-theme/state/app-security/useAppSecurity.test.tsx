import { BCDispatchAction, BCSCSecureState, BCState, initialState } from '@/store'
import { useStore } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import {
  AccountSecurityMethod,
  getAccountSecurityMethod,
  getHideDeviceAuthPrepFlag,
  setAccountSecurityMethod,
  setHideDeviceAuthPrepFlag,
} from 'react-native-bcsc-core'
import { SecurityMethod } from './security-method'
import { useAppSecurity } from './useAppSecurity'

jest.mock('react-native-bcsc-core')

const mockGetAccountSecurityMethod = jest.mocked(getAccountSecurityMethod)
const mockSetAccountSecurityMethod = jest.mocked(setAccountSecurityMethod)
const mockGetHideDeviceAuthPrepFlag = jest.mocked(getHideDeviceAuthPrepFlag)
const mockSetHideDeviceAuthPrepFlag = jest.mocked(setHideDeviceAuthPrepFlag)

interface Seed {
  bcscSecure?: Partial<BCSCSecureState>
  didAuthenticate?: boolean
}

const renderWithAppSecurity = ({ bcscSecure = {}, didAuthenticate = false }: Seed = {}) =>
  renderHook(
    () => {
      const [, dispatch] = useStore<BCState>()
      return { appSecurity: useAppSecurity(), dispatch }
    },
    {
      wrapper: ({ children }: PropsWithChildren) => (
        <BasicAppContext
          initialStateOverride={{
            bcscSecure: { ...initialState.bcscSecure, ...bcscSecure },
            authentication: { didAuthenticate },
          }}
        >
          {children}
        </BasicAppContext>
      ),
    }
  )

const UNLOCKED: Seed = {
  bcscSecure: { securityMethod: SecurityMethod.PinNoDeviceAuth, walletKey: 'wallet-key' },
  didAuthenticate: true,
}

describe('useAppSecurity', () => {
  // One value behind both native mocks, so a read sees what was saved
  let savedHideDeviceAuthPrep: boolean | undefined

  beforeEach(() => {
    savedHideDeviceAuthPrep = undefined
    mockGetHideDeviceAuthPrepFlag.mockImplementation(async () => savedHideDeviceAuthPrep as boolean)
    mockSetHideDeviceAuthPrepFlag.mockImplementation(async (hide) => {
      savedHideDeviceAuthPrep = hide
      return true
    })
  })

  it('returns the security method, the wallet key and whether the user has unlocked', () => {
    const { result } = renderWithAppSecurity({
      bcscSecure: { securityMethod: SecurityMethod.PinWithDeviceAuth, walletKey: 'wallet-key' },
      didAuthenticate: true,
    })

    expect(result.current.appSecurity.securityMethod).toBe(SecurityMethod.PinWithDeviceAuth)
    expect(result.current.appSecurity.walletKey).toBe('wallet-key')
    expect(result.current.appSecurity.didAuthenticate).toBe(true)
  })

  it('returns no security method and no wallet key while the app is locked', () => {
    const { result } = renderWithAppSecurity()

    expect(result.current.appSecurity.securityMethod).toBeUndefined()
    expect(result.current.appSecurity.walletKey).toBeUndefined()
    expect(result.current.appSecurity.didAuthenticate).toBe(false)
  })

  describe('updateSecurityMethod', () => {
    it('returns the new method once the save resolves', async () => {
      let resolveWrite: (saved: boolean) => void = () => {}
      mockSetAccountSecurityMethod.mockReturnValueOnce(new Promise((resolve) => (resolveWrite = resolve)))
      const { result } = renderWithAppSecurity(UNLOCKED)

      let update: Promise<void> | undefined
      act(() => {
        update = result.current.appSecurity.updateSecurityMethod(SecurityMethod.DeviceAuth)
      })

      expect(result.current.appSecurity.securityMethod).toBe(SecurityMethod.PinNoDeviceAuth)

      await act(async () => {
        resolveWrite(true)
        await update
      })

      expect(result.current.appSecurity.securityMethod).toBe(SecurityMethod.DeviceAuth)
    })

    it('rejects with the native rejection and keeps the method when the save fails', async () => {
      const failure = Object.assign(new Error('native E_ACCOUNT_NOT_FOUND'), { code: 'E_ACCOUNT_NOT_FOUND' })
      mockSetAccountSecurityMethod.mockRejectedValueOnce(failure)
      const { result } = renderWithAppSecurity(UNLOCKED)

      let thrown: unknown
      await act(async () => {
        thrown = await result.current.appSecurity
          .updateSecurityMethod(SecurityMethod.DeviceAuth)
          .catch((error: unknown) => error)
      })

      expect(thrown).toBe(failure)
      expect(result.current.appSecurity.securityMethod).toBe(SecurityMethod.PinNoDeviceAuth)
    })

    // Pins what unlock reads back from native storage; goes when the method moves into the store
    describe('native save', () => {
      it('saves the method to the native account as the native enum', async () => {
        const { result } = renderWithAppSecurity(UNLOCKED)

        await act(() => result.current.appSecurity.updateSecurityMethod(SecurityMethod.DeviceAuth))

        expect(mockSetAccountSecurityMethod).toHaveBeenCalledWith(AccountSecurityMethod.DeviceAuth)
      })

      it("saves the device authentication info choice to native storage as don't show again", async () => {
        const { result } = renderWithAppSecurity()

        await act(() => result.current.appSecurity.dismissDeviceAuthInfo())

        expect(mockSetHideDeviceAuthPrepFlag).toHaveBeenCalledWith(true)
      })
    })
  })

  describe('device authentication info choice', () => {
    const readDismissed = async (appSecurity: ReturnType<typeof useAppSecurity>) => {
      let dismissed: boolean | undefined
      await act(async () => {
        dismissed = await appSecurity.readDeviceAuthInfoDismissed()
      })
      return dismissed
    }

    it('reads as not dismissed when nothing is saved', async () => {
      const { result } = renderWithAppSecurity()

      expect(await readDismissed(result.current.appSecurity)).toBe(false)
    })

    it('reads as dismissed once dismissed, while the app is still locked', async () => {
      const { result } = renderWithAppSecurity()

      await act(() => result.current.appSecurity.dismissDeviceAuthInfo())

      expect(result.current.appSecurity.didAuthenticate).toBe(false)
      expect(await readDismissed(result.current.appSecurity)).toBe(true)
    })

    it('rejects with the native rejection when the read fails', async () => {
      const failure = new Error('native read failed')
      mockGetHideDeviceAuthPrepFlag.mockRejectedValueOnce(failure)
      const { result } = renderWithAppSecurity()

      await expect(result.current.appSecurity.readDeviceAuthInfoDismissed()).rejects.toBe(failure)
    })

    it('rejects with the native rejection and stays not dismissed when the save fails', async () => {
      const failure = new Error('native save failed')
      mockSetHideDeviceAuthPrepFlag.mockRejectedValueOnce(failure)
      const { result } = renderWithAppSecurity()

      await expect(result.current.appSecurity.dismissDeviceAuthInfo()).rejects.toBe(failure)
      expect(await readDismissed(result.current.appSecurity)).toBe(false)
    })
  })

  describe('readSecurityMethod', () => {
    it('resolves the native account method as the app enum and changes nothing returned', async () => {
      mockGetAccountSecurityMethod.mockResolvedValueOnce(AccountSecurityMethod.DeviceAuth)
      const { result } = renderWithAppSecurity(UNLOCKED)

      let read: SecurityMethod | undefined
      await act(async () => {
        read = await result.current.appSecurity.readSecurityMethod()
      })

      expect(read).toBe(SecurityMethod.DeviceAuth)
      expect(result.current.appSecurity.securityMethod).toBe(SecurityMethod.PinNoDeviceAuth)
    })

    it('rejects with the native rejection when there is no account', async () => {
      const failure = Object.assign(new Error('native E_ACCOUNT_NOT_FOUND'), { code: 'E_ACCOUNT_NOT_FOUND' })
      mockGetAccountSecurityMethod.mockRejectedValueOnce(failure)
      const { result } = renderWithAppSecurity()

      let thrown: unknown
      await act(async () => {
        thrown = await result.current.appSecurity.readSecurityMethod().catch((error: unknown) => error)
      })

      expect(thrown).toBe(failure)
      expect(result.current.appSecurity.securityMethod).toBeUndefined()
    })
  })

  it('returns a new wallet key at once, and none once it is cleared', () => {
    const { result } = renderWithAppSecurity(UNLOCKED)

    act(() => result.current.appSecurity.updateWalletKey('rotated-key'))
    expect(result.current.appSecurity.walletKey).toBe('rotated-key')

    act(() => result.current.appSecurity.updateWalletKey(undefined))
    expect(result.current.appSecurity.walletKey).toBeUndefined()
  })

  it('returns whether the user has unlocked, as sign-in and updateDidAuthenticate set it', () => {
    const { result } = renderWithAppSecurity()

    act(() => result.current.dispatch({ type: BCDispatchAction.SUCCESSFUL_AUTH }))
    expect(result.current.appSecurity.didAuthenticate).toBe(true)

    act(() => result.current.appSecurity.updateDidAuthenticate(false))
    expect(result.current.appSecurity.didAuthenticate).toBe(false)

    act(() => result.current.appSecurity.updateDidAuthenticate(true))
    expect(result.current.appSecurity.didAuthenticate).toBe(true)
  })

  it('keeps the returned object and its callbacks across an unrelated store change', () => {
    const { result } = renderWithAppSecurity(UNLOCKED)
    const before = result.current.appSecurity

    act(() => result.current.dispatch({ type: BCDispatchAction.SET_VERIFICATION_SKIPPED, payload: [true] }))

    expect(result.current.appSecurity).toBe(before)
    expect(result.current.appSecurity.updateSecurityMethod).toBe(before.updateSecurityMethod)
    expect(result.current.appSecurity.readSecurityMethod).toBe(before.readSecurityMethod)
    expect(result.current.appSecurity.readDeviceAuthInfoDismissed).toBe(before.readDeviceAuthInfoDismissed)
    expect(result.current.appSecurity.dismissDeviceAuthInfo).toBe(before.dismissDeviceAuthInfo)
    expect(result.current.appSecurity.updateWalletKey).toBe(before.updateWalletKey)
    expect(result.current.appSecurity.updateDidAuthenticate).toBe(before.updateDidAuthenticate)
  })
})
