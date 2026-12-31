import { BCDispatchAction, BCState, initialState } from '@/store'
import { useStore } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { AccountSecurityMethod, getAccount, NativeAccount, setAccount } from 'react-native-bcsc-core'
import { SecurityMethod } from '../app-security/security-method'
import { useAccount } from './useAccount'

jest.mock('react-native-bcsc-core')

const mockGetAccount = jest.mocked(getAccount)
const mockSetAccount = jest.mocked(setAccount)

const ISSUER = 'https://id.example.com/device/'

const renderWithAccount = (bcsc: Partial<BCState['bcsc']> = {}) => {
  const renders: { hasAccount: boolean; didAuthenticate: boolean }[] = []
  const hook = renderHook(
    () => {
      const [store, dispatch] = useStore<BCState>()
      const account = useAccount()
      renders.push({ hasAccount: account.hasAccount, didAuthenticate: store.authentication.didAuthenticate })
      return { account, dispatch }
    },
    {
      wrapper: ({ children }: PropsWithChildren) => (
        <BasicAppContext initialStateOverride={{ bcsc: { ...initialState.bcsc, ...bcsc } }}>{children}</BasicAppContext>
      ),
    }
  )

  return { ...hook, renders }
}

const createAccountWith = (account: ReturnType<typeof useAccount>) =>
  account.createAccount({ issuer: ISSUER, getSecurityMethod: () => SecurityMethod.PinWithDeviceAuth })

describe('useAccount', () => {
  afterEach(() => {
    mockGetAccount.mockReset()
    mockSetAccount.mockReset()
  })

  it('returns whether an account is known and its nickname', () => {
    const { result } = renderWithAccount({ hasAccount: true, selectedNickname: 'Work phone' })

    expect(result.current.account.hasAccount).toBe(true)
    expect(result.current.account.nickname).toBe('Work phone')
  })

  it('returns no account and no nickname when none are saved', () => {
    const { result } = renderWithAccount({ hasAccount: false, selectedNickname: undefined })

    expect(result.current.account.hasAccount).toBe(false)
    expect(result.current.account.nickname).toBeUndefined()
  })

  it('returns the new nickname at once when it is updated', () => {
    const { result } = renderWithAccount({ selectedNickname: 'Work phone' })

    act(() => result.current.account.updateNickname('Home phone'))

    expect(result.current.account.nickname).toBe('Home phone')
    expect(mockGetAccount).not.toHaveBeenCalled()
    expect(mockSetAccount).not.toHaveBeenCalled()
  })

  it('creates the account and resolves true when none is stored, leaving hasAccount false', async () => {
    mockGetAccount.mockResolvedValue(null)
    const { result } = renderWithAccount({ hasAccount: false })

    let created: boolean | undefined
    await act(async () => {
      created = await createAccountWith(result.current.account)
    })

    expect(created).toBe(true)
    expect(mockSetAccount).toHaveBeenCalledWith({
      issuer: ISSUER,
      securityMethod: AccountSecurityMethod.PinWithDeviceAuth,
    })
    expect(result.current.account.hasAccount).toBe(false)
  })

  it('resolves false and saves nothing when an account is stored, leaving hasAccount false', async () => {
    mockGetAccount.mockResolvedValue({ issuer: ISSUER } as NativeAccount)
    const { result } = renderWithAccount({ hasAccount: false })

    let created: boolean | undefined
    await act(async () => {
      created = await createAccountWith(result.current.account)
    })

    expect(created).toBe(false)
    expect(mockSetAccount).not.toHaveBeenCalled()
    expect(result.current.account.hasAccount).toBe(false)
  })

  it('rejects with the read rejection and changes neither hasAccount nor the nickname', async () => {
    const failure = Object.assign(new Error('native E_GET_ACCOUNT_ERROR'), { code: 'E_GET_ACCOUNT_ERROR' })
    mockGetAccount.mockRejectedValue(failure)
    const { result } = renderWithAccount({ hasAccount: false, selectedNickname: 'Work phone' })

    let thrown: unknown
    await act(async () => {
      thrown = await createAccountWith(result.current.account).catch((error: unknown) => error)
    })

    expect(thrown).toBe(failure)
    expect(mockSetAccount).not.toHaveBeenCalled()
    expect(result.current.account.hasAccount).toBe(false)
    expect(result.current.account.nickname).toBe('Work phone')
  })

  it('saves an accepted nickname natively and leaves the store nickname alone', async () => {
    mockSetAccount.mockResolvedValue(undefined)
    const { result } = renderWithAccount({ selectedNickname: 'Work phone' })

    await act(() =>
      result.current.account.persistNickname({
        issuer: ISSUER,
        securityMethod: AccountSecurityMethod.DeviceAuth,
        nickname: 'Home phone',
      })
    )

    expect(mockSetAccount).toHaveBeenCalledTimes(1)
    expect(mockSetAccount).toHaveBeenCalledWith({
      issuer: ISSUER,
      securityMethod: AccountSecurityMethod.DeviceAuth,
      nickname: 'Home phone',
      didPostNicknameToServer: true,
    })
    expect(result.current.account.nickname).toBe('Work phone')
  })

  it('rejects with the native rejection when the nickname save fails', async () => {
    const failure = Object.assign(new Error('native E_SET_ACCOUNT_ERROR'), { code: 'E_SET_ACCOUNT_ERROR' })
    mockSetAccount.mockRejectedValue(failure)
    const { result } = renderWithAccount({ selectedNickname: 'Work phone' })

    let thrown: unknown
    await act(async () => {
      thrown = await result.current.account
        .persistNickname({
          issuer: ISSUER,
          securityMethod: AccountSecurityMethod.DeviceAuth,
          nickname: 'Home phone',
        })
        .catch((error: unknown) => error)
    })

    expect(thrown).toBe(failure)
    expect(result.current.account.nickname).toBe('Work phone')
  })

  it('shows hasAccount and didAuthenticate change together on successful authentication', () => {
    const { result, renders } = renderWithAccount({ hasAccount: false })
    expect(renders.at(-1)).toEqual({ hasAccount: false, didAuthenticate: false })

    act(() => result.current.dispatch({ type: BCDispatchAction.SUCCESSFUL_AUTH }))

    expect(renders.at(-1)).toEqual({ hasAccount: true, didAuthenticate: true })
    expect(renders.filter((render) => render.hasAccount !== render.didAuthenticate)).toEqual([])
  })

  it('keeps the returned object and its callbacks across an unrelated store change', () => {
    const { result } = renderWithAccount({ hasAccount: true, selectedNickname: 'Work phone' })
    const before = result.current.account

    act(() => result.current.dispatch({ type: BCDispatchAction.SET_VERIFICATION_SKIPPED, payload: [true] }))

    expect(result.current.account).toBe(before)
    expect(result.current.account.createAccount).toBe(before.createAccount)
    expect(result.current.account.updateNickname).toBe(before.updateNickname)
    expect(result.current.account.persistNickname).toBe(before.persistNickname)
  })
})
