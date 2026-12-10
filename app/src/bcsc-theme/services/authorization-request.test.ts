import { AppError } from '@/errors/appError'
import { AppEventCode } from '@/events/appEventCode'
import type { BifoldLogger } from '@bifold/core'
import { getAuthorizationRequest, NativeAuthorizationRequest, setAuthorizationRequest } from 'react-native-bcsc-core'
import { saveAuthorizationRequestFields } from './authorization-request'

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
