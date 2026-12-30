import { SecurityMethod } from '@/bcsc-theme/state/app-security/security-method'
import { AccountSecurityMethod, getAccount, NativeAccount, setAccount } from 'react-native-bcsc-core'
import { createAccountIfMissing, readAccount, saveAccountNickname } from './account'

jest.mock('react-native-bcsc-core')

const mockGetAccount = jest.mocked(getAccount)
const mockSetAccount = jest.mocked(setAccount)

const ISSUER = 'https://id.example.com/device/'
const storedAccount = { issuer: ISSUER, clientID: 'client-1' } as NativeAccount
const nativeError = (code: string) => Object.assign(new Error(`native ${code}`), { code })

describe('readAccount', () => {
  afterEach(() => {
    mockGetAccount.mockReset()
  })

  it('resolves the stored account', async () => {
    mockGetAccount.mockResolvedValue(storedAccount)

    await expect(readAccount()).resolves.toBe(storedAccount)
  })

  it('resolves null when there is no account', async () => {
    mockGetAccount.mockResolvedValue(null)

    await expect(readAccount()).resolves.toBeNull()
  })

  it('rejects with the native rejection unchanged', async () => {
    const failure = nativeError('E_GET_ACCOUNT_ERROR')
    mockGetAccount.mockRejectedValue(failure)

    await expect(readAccount()).rejects.toBe(failure)
  })
})

describe('createAccountIfMissing', () => {
  afterEach(() => {
    mockGetAccount.mockReset()
    mockSetAccount.mockReset()
  })

  it('saves the issuer and the method as the native enum, with no client ID, and resolves true when there is no account', async () => {
    mockGetAccount.mockResolvedValue(null)
    const getSecurityMethod = jest.fn().mockResolvedValue(SecurityMethod.PinWithDeviceAuth)

    await expect(createAccountIfMissing({ issuer: ISSUER, getSecurityMethod })).resolves.toBe(true)

    expect(mockSetAccount).toHaveBeenCalledTimes(1)
    expect(mockSetAccount).toHaveBeenCalledWith({
      issuer: ISSUER,
      securityMethod: AccountSecurityMethod.PinWithDeviceAuth,
    })
  })

  it('reads first, works out the security method next, and saves last', async () => {
    mockGetAccount.mockResolvedValue(null)
    const getSecurityMethod = jest.fn().mockReturnValue(SecurityMethod.DeviceAuth)

    await createAccountIfMissing({ issuer: ISSUER, getSecurityMethod })

    const [read] = mockGetAccount.mock.invocationCallOrder
    const [method] = getSecurityMethod.mock.invocationCallOrder
    const [save] = mockSetAccount.mock.invocationCallOrder
    expect(read).toBeLessThan(method)
    expect(method).toBeLessThan(save)
  })

  it('resolves false and leaves the account alone, without working out the security method, when one exists', async () => {
    mockGetAccount.mockResolvedValue(storedAccount)
    const getSecurityMethod = jest.fn()

    await expect(createAccountIfMissing({ issuer: ISSUER, getSecurityMethod })).resolves.toBe(false)

    expect(getSecurityMethod).not.toHaveBeenCalled()
    expect(mockSetAccount).not.toHaveBeenCalled()
  })

  it('rejects with the read rejection, without working out the security method or saving', async () => {
    const failure = nativeError('E_GET_ACCOUNT_ERROR')
    mockGetAccount.mockRejectedValue(failure)
    const getSecurityMethod = jest.fn()

    await expect(createAccountIfMissing({ issuer: ISSUER, getSecurityMethod })).rejects.toBe(failure)

    expect(getSecurityMethod).not.toHaveBeenCalled()
    expect(mockSetAccount).not.toHaveBeenCalled()
  })

  it('rejects with the security method rejection and saves nothing', async () => {
    const failure = nativeError('E_CAN_DEVICE_AUTH_ERROR')
    mockGetAccount.mockResolvedValue(null)
    const getSecurityMethod = jest.fn().mockRejectedValue(failure)

    await expect(createAccountIfMissing({ issuer: ISSUER, getSecurityMethod })).rejects.toBe(failure)

    expect(mockSetAccount).not.toHaveBeenCalled()
  })

  it('rejects with the save rejection', async () => {
    const failure = nativeError('E_SET_ACCOUNT_ERROR')
    mockGetAccount.mockResolvedValue(null)
    mockSetAccount.mockRejectedValue(failure)

    await expect(
      createAccountIfMissing({ issuer: ISSUER, getSecurityMethod: () => SecurityMethod.DeviceAuth })
    ).rejects.toBe(failure)
  })
})

describe('saveAccountNickname', () => {
  afterEach(() => {
    mockGetAccount.mockReset()
    mockSetAccount.mockReset()
  })

  it('saves exactly the issuer, security method, nickname and the server-accepted flag, without reading the stored account', async () => {
    mockGetAccount.mockResolvedValue({
      ...storedAccount,
      displayName: 'Old name',
      nickname: 'Old name',
    } as NativeAccount)
    await saveAccountNickname({
      issuer: ISSUER,
      securityMethod: AccountSecurityMethod.PinNoDeviceAuth,
      nickname: 'Work phone',
    })

    expect(mockSetAccount).toHaveBeenCalledTimes(1)
    expect(mockSetAccount).toHaveBeenCalledWith({
      issuer: ISSUER,
      securityMethod: AccountSecurityMethod.PinNoDeviceAuth,
      nickname: 'Work phone',
      didPostNicknameToServer: true,
    })
    expect(mockGetAccount).not.toHaveBeenCalled()
  })

  it('rejects with the save rejection unchanged', async () => {
    const failure = nativeError('E_SET_ACCOUNT_ERROR')
    mockSetAccount.mockRejectedValue(failure)

    await expect(
      saveAccountNickname({ issuer: ISSUER, securityMethod: AccountSecurityMethod.DeviceAuth, nickname: 'Work phone' })
    ).rejects.toBe(failure)
  })
})
