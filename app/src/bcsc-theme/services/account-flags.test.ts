import { AppError } from '@/errors/appError'
import { AppEventCode } from '@/events/appEventCode'
import type { BifoldLogger } from '@bifold/core'
import { AccountFlags, getAccountFlags, setAccountFlags } from 'react-native-bcsc-core'
import { saveAccountFlagsFields } from './account-flags'

jest.mock('react-native-bcsc-core')

const mockGetAccountFlags = jest.mocked(getAccountFlags)
const mockSetAccountFlags = jest.mocked(setAccountFlags)

const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() } as unknown as BifoldLogger

const nativeError = (code: string) => Object.assign(new Error(`native ${code}`), { code })

describe('saveAccountFlagsFields', () => {
  afterEach(() => {
    mockGetAccountFlags.mockReset()
    mockSetAccountFlags.mockReset()
  })

  it('saves the new fields merged into the record already stored', async () => {
    mockGetAccountFlags.mockResolvedValue({
      emailAddress: 'user@example.com',
      isEmailVerified: true,
    } as AccountFlags)

    await saveAccountFlagsFields({ userSubmittedVerificationVideo: true }, logger)

    expect(mockSetAccountFlags).toHaveBeenCalledWith({
      emailAddress: 'user@example.com',
      isEmailVerified: true,
      userSubmittedVerificationVideo: true,
    })
  })

  it('saves when no record exists', async () => {
    mockGetAccountFlags.mockResolvedValue(undefined as unknown as AccountFlags)

    await saveAccountFlagsFields({ userSkippedEmailVerification: true }, logger)

    expect(mockSetAccountFlags).toHaveBeenCalledWith({ userSkippedEmailVerification: true })
  })

  it('rejects with the mapped error when the save is rejected', async () => {
    mockGetAccountFlags.mockResolvedValue({} as AccountFlags)
    mockSetAccountFlags.mockRejectedValue(nativeError('E_SET_ACCOUNT_FLAGS_ERROR'))

    const failure = saveAccountFlagsFields({ isEmailVerified: true }, logger)

    await expect(failure).rejects.toBeInstanceOf(AppError)
    await expect(failure).rejects.toMatchObject({ appEvent: AppEventCode.NATIVE_STORAGE_WRITE_FAILED })
  })

  it('rejects and saves nothing when the read is rejected', async () => {
    mockGetAccountFlags.mockRejectedValue(nativeError('E_GET_ACCOUNT_FLAGS_ERROR'))

    await expect(saveAccountFlagsFields({ isEmailVerified: true }, logger)).rejects.toMatchObject({
      appEvent: AppEventCode.NATIVE_STORAGE_READ_FAILED,
    })
    expect(mockSetAccountFlags).not.toHaveBeenCalled()
  })
})
