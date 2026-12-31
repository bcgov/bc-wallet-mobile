import { AppError } from '@/errors/appError'
import { AppEventCode } from '@/events/appEventCode'
import type { BifoldLogger } from '@bifold/core'
import { getAuthorizationRequest, NativeAuthorizationRequest, setAuthorizationRequest } from 'react-native-bcsc-core'
import { removeAuthorizationRequestFields, saveAuthorizationRequestFields } from './authorization-request'

jest.mock('react-native-bcsc-core')

const mockGetAuthorizationRequest = jest.mocked(getAuthorizationRequest)
const mockSetAuthorizationRequest = jest.mocked(setAuthorizationRequest)

const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() } as unknown as BifoldLogger

const nativeError = (code: string) => Object.assign(new Error(`native ${code}`), { code })

describe('saveAuthorizationRequestFields', () => {
  afterEach(() => {
    mockGetAuthorizationRequest.mockReset()
    mockSetAuthorizationRequest.mockReset()
  })

  it('saves the new fields merged into the record already stored', async () => {
    mockGetAuthorizationRequest.mockResolvedValue({
      deviceCode: 'device-code',
      verificationOptions: 'back_check',
    } as NativeAuthorizationRequest)

    await saveAuthorizationRequestFields({ verificationOptions: 'back_check counter' }, logger)

    expect(mockSetAuthorizationRequest).toHaveBeenCalledWith({
      deviceCode: 'device-code',
      verificationOptions: 'back_check counter',
    })
  })

  it('saves when no record exists', async () => {
    mockGetAuthorizationRequest.mockResolvedValue(undefined as unknown as NativeAuthorizationRequest)

    await saveAuthorizationRequestFields({ backCheckVerificationId: 'request-1' }, logger)

    expect(mockSetAuthorizationRequest).toHaveBeenCalledWith({ backCheckVerificationId: 'request-1' })
  })

  it('rejects with the mapped error when the save is rejected', async () => {
    mockGetAuthorizationRequest.mockResolvedValue({} as NativeAuthorizationRequest)
    mockSetAuthorizationRequest.mockRejectedValue(nativeError('E_SET_AUTH_REQUEST_ERROR'))

    const failure = saveAuthorizationRequestFields({ cardProcess: undefined }, logger)

    await expect(failure).rejects.toBeInstanceOf(AppError)
    await expect(failure).rejects.toMatchObject({ appEvent: AppEventCode.NATIVE_STORAGE_WRITE_FAILED })
  })

  it('rejects and saves nothing when the read is rejected', async () => {
    mockGetAuthorizationRequest.mockRejectedValue(nativeError('E_GET_AUTH_REQUEST_ERROR'))

    await expect(saveAuthorizationRequestFields({ cardProcess: undefined }, logger)).rejects.toMatchObject({
      appEvent: AppEventCode.NATIVE_STORAGE_READ_FAILED,
    })
    expect(mockSetAuthorizationRequest).not.toHaveBeenCalled()
  })
})

describe('removeAuthorizationRequestFields', () => {
  afterEach(() => {
    mockGetAuthorizationRequest.mockReset()
    mockSetAuthorizationRequest.mockReset()
  })

  it('saves the record without the removed fields, keeping the others', async () => {
    mockGetAuthorizationRequest.mockResolvedValue({
      deviceCode: 'device-code',
      userCode: '12345678',
      expiry: 1765843199,
      csn: 'S12345678',
    } as NativeAuthorizationRequest)

    await removeAuthorizationRequestFields(['deviceCode', 'userCode', 'expiry'], logger)

    expect(mockSetAuthorizationRequest).toHaveBeenCalledWith({ csn: 'S12345678' })
  })

  it('removes the fields that are saved when others are not', async () => {
    mockGetAuthorizationRequest.mockResolvedValue({
      deviceCode: 'device-code',
      csn: 'S12345678',
    } as NativeAuthorizationRequest)

    await removeAuthorizationRequestFields(['deviceCode', 'userCode', 'expiry'], logger)

    expect(mockSetAuthorizationRequest).toHaveBeenCalledWith({ csn: 'S12345678' })
  })

  it.each([
    ['no record exists', null],
    ['the record has none of the fields, as on Android', { csn: 'S12345678' }],
    ['the fields are null, as on iOS', { csn: 'S12345678', deviceCode: null, userCode: null }],
    ['the client ID is empty, as Android can import it from v3', { csn: 'S12345678', clientID: '' }],
  ])('saves nothing when %s', async (_label, record) => {
    mockGetAuthorizationRequest.mockResolvedValue(record as NativeAuthorizationRequest | null)

    await removeAuthorizationRequestFields(['clientID', 'deviceCode', 'userCode'], logger)

    expect(mockSetAuthorizationRequest).not.toHaveBeenCalled()
  })

  it('rejects with the mapped error when the save is rejected', async () => {
    mockGetAuthorizationRequest.mockResolvedValue({ deviceCode: 'device-code' } as NativeAuthorizationRequest)
    mockSetAuthorizationRequest.mockRejectedValue(nativeError('E_SET_AUTH_REQUEST_ERROR'))

    const failure = removeAuthorizationRequestFields(['deviceCode'], logger)

    await expect(failure).rejects.toBeInstanceOf(AppError)
    await expect(failure).rejects.toMatchObject({ appEvent: AppEventCode.NATIVE_STORAGE_WRITE_FAILED })
  })

  it('rejects and saves nothing when the read is rejected', async () => {
    mockGetAuthorizationRequest.mockRejectedValue(nativeError('E_GET_AUTH_REQUEST_ERROR'))

    await expect(removeAuthorizationRequestFields(['deviceCode'], logger)).rejects.toMatchObject({
      appEvent: AppEventCode.NATIVE_STORAGE_READ_FAILED,
    })
    expect(mockSetAuthorizationRequest).not.toHaveBeenCalled()
  })
})
