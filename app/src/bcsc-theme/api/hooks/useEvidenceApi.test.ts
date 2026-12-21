import useEvidenceApi from '@/bcsc-theme/api/hooks/useEvidenceApi'
import { EVIDENCE_UPLOAD_TIMEOUT_MS } from '@/constants'
import { cancelVerificationReminders } from '@/services/notifications/verificationReminders'
import * as Bifold from '@bifold/core'
import { act, renderHook } from '@testing-library/react-native'
import { getAccount } from 'react-native-bcsc-core'

jest.mock('react-native-bcsc-core')
jest.mock('@/services/notifications/verificationReminders', () => ({
  cancelVerificationReminders: jest.fn(),
  scheduleVerificationReminders: jest.fn(),
}))

const mockUpdateDeviceCodes = jest.fn().mockResolvedValue(undefined)
jest.mock('@/bcsc-theme/hooks/useSecureActions', () => ({
  __esModule: true,
  default: jest.fn(() => ({})),
}))
// The real hook reads the codes from the seeded store; only its write is replaced
jest.mock('@/bcsc-theme/state/device-codes/useDeviceCodes', () => {
  const actual = jest.requireActual('@/bcsc-theme/state/device-codes/useDeviceCodes')
  return { useDeviceCodes: () => ({ ...actual.useDeviceCodes(), updateDeviceCodes: mockUpdateDeviceCodes }) }
})

jest.mock('@bifold/core', () => {
  const actual = jest.requireActual('@bifold/core')
  return {
    ...actual,
    useStore: jest.fn(),
    // The logger the real useDeviceCodes takes; there is no container to resolve it from
    useServices: jest.fn(() => [{ debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() }]),
  }
})

describe('useEvidenceApi - verification deadline reconciliation', () => {
  const CURRENT_EXPIRY = new Date('2026-06-08T12:00:00Z')
  const TWO_DAYS = 172800

  const submitPayload = { upload_uris: ['u1'], sha256: 'sha' }

  const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
  const mockDispatch = jest.fn()
  const mockStore: any = {
    bcsc: {},
    bcscSecure: { deviceCode: 'test-device-code', deviceCodeExpiresAt: CURRENT_EXPIRY },
  }

  const apiClient: any = {
    endpoints: { evidence: 'https://example.test/evidence' },
    get: jest.fn(),
    put: jest.fn(),
    post: jest.fn(),
    logger: mockLogger,
  }

  const renderApi = () => renderHook(() => useEvidenceApi(apiClient)).result

  beforeEach(() => {
    jest.clearAllMocks()
    mockUpdateDeviceCodes.mockResolvedValue(undefined)
    ;(getAccount as jest.Mock).mockResolvedValue({ clientID: 'client-id', issuer: 'issuer' })
    jest.mocked(Bifold.useStore).mockReturnValue([mockStore as Bifold.State, mockDispatch])
    // The same logger the API client holds, as in the app
    jest.mocked(Bifold.useServices).mockReturnValue([mockLogger as unknown as Bifold.BifoldLogger])
  })

  it('cancels reminders when status is verified and does not touch the deadline', async () => {
    apiClient.get.mockResolvedValue({ data: { id: 'v1', status: 'verified' } })
    const result = renderApi()

    await act(async () => {
      await result.current.getVerificationRequestStatus('v1')
    })

    expect(cancelVerificationReminders).toHaveBeenCalledTimes(1)
    expect(cancelVerificationReminders).toHaveBeenCalledWith(mockLogger)
    expect(mockUpdateDeviceCodes).not.toHaveBeenCalled()
  })

  it('cancels reminders when status is cancelled', async () => {
    apiClient.get.mockResolvedValue({ data: { id: 'v1', status: 'cancelled' } })
    const result = renderApi()

    await act(async () => {
      await result.current.getVerificationRequestStatus('v1')
    })

    expect(cancelVerificationReminders).toHaveBeenCalledTimes(1)
    expect(cancelVerificationReminders).toHaveBeenCalledWith(mockLogger)
    expect(mockUpdateDeviceCodes).not.toHaveBeenCalled()
  })

  it('extends the deadline (existing expiry + expiry_extended_by, pinned to end of day) on the submit PUT', async () => {
    apiClient.put.mockResolvedValue({ data: { id: 'v1', status: 'pending', expiry_extended_by: TWO_DAYS } })
    const result = renderApi()

    await act(async () => {
      await result.current.sendVerificationRequest('v1', submitPayload)
    })

    const expected = new Date(CURRENT_EXPIRY.getTime() + TWO_DAYS * 1000)
    expected.setHours(23, 59, 59, 0)
    expect(mockUpdateDeviceCodes).toHaveBeenCalledWith({ deviceCodeExpiresAt: expected })
    expect(cancelVerificationReminders).not.toHaveBeenCalled()
  })

  it('never extends the deadline from a status GET, even if the response carries an extension field', async () => {
    // The status GET carries no expiry field on the wire; polling it must not compound the deadline.
    apiClient.get.mockResolvedValue({ data: { id: 'v1', status: 'pending', expiry_extended_by: TWO_DAYS } })
    const result = renderApi()

    await act(async () => {
      await result.current.getVerificationRequestStatus('v1')
      await result.current.getVerificationRequestStatus('v1')
    })

    expect(mockUpdateDeviceCodes).not.toHaveBeenCalled()
  })

  it('does nothing when the submit response carries no expiry_extended_by', async () => {
    apiClient.put.mockResolvedValue({ data: { id: 'v1', status: 'pending' } })
    const result = renderApi()

    await act(async () => {
      await result.current.sendVerificationRequest('v1', submitPayload)
    })

    expect(mockUpdateDeviceCodes).not.toHaveBeenCalled()
  })

  it.each([['not-a-number'], [Number.NaN], [Number.POSITIVE_INFINITY], [0], [-1]])(
    'does nothing when expiry_extended_by is %p',
    async (expiryExtendedBy) => {
      apiClient.put.mockResolvedValue({ data: { id: 'v1', status: 'pending', expiry_extended_by: expiryExtendedBy } })
      const result = renderApi()

      await act(async () => {
        await result.current.sendVerificationRequest('v1', submitPayload)
      })

      expect(mockUpdateDeviceCodes).not.toHaveBeenCalled()
    }
  )

  it('does not move the deadline earlier when the extension would not push it later', async () => {
    // Existing expiry already near end-of-day; a tiny extension pins back to the same day's 23:59:59,
    // which is not later, so the only-ever-extend guard leaves it untouched.
    jest.mocked(Bifold.useStore).mockReturnValue([
      {
        ...mockStore,
        bcscSecure: { deviceCode: 'test-device-code', deviceCodeExpiresAt: new Date('2026-06-08T23:59:59.500Z') },
      } as Bifold.State,
      mockDispatch,
    ])
    apiClient.put.mockResolvedValue({ data: { id: 'v1', status: 'pending', expiry_extended_by: 0.4 } })
    const result = renderApi()

    await act(async () => {
      await result.current.sendVerificationRequest('v1', submitPayload)
    })

    expect(mockUpdateDeviceCodes).not.toHaveBeenCalled()
  })

  it('does nothing when there is no existing expiry to extend', async () => {
    jest.mocked(Bifold.useStore).mockReturnValue([
      {
        ...mockStore,
        bcscSecure: { deviceCode: 'test-device-code', deviceCodeExpiresAt: undefined },
      } as Bifold.State,
      mockDispatch,
    ])
    apiClient.put.mockResolvedValue({ data: { id: 'v1', status: 'pending', expiry_extended_by: TWO_DAYS } })
    const result = renderApi()

    await act(async () => {
      await result.current.sendVerificationRequest('v1', submitPayload)
    })

    expect(mockUpdateDeviceCodes).not.toHaveBeenCalled()
  })

  it('cancels reminders and skips the extension when the submit response is terminal', async () => {
    apiClient.put.mockResolvedValue({ data: { id: 'v1', status: 'cancelled', expiry_extended_by: TWO_DAYS } })
    const result = renderApi()

    await act(async () => {
      await result.current.sendVerificationRequest('v1', submitPayload)
    })

    expect(cancelVerificationReminders).toHaveBeenCalledTimes(1)
    expect(cancelVerificationReminders).toHaveBeenCalledWith(mockLogger)
    expect(mockUpdateDeviceCodes).not.toHaveBeenCalled()
  })

  it('logs and does not throw when persisting the extended expiry fails', async () => {
    mockUpdateDeviceCodes.mockRejectedValueOnce(new Error('storage boom'))
    apiClient.put.mockResolvedValue({ data: { id: 'v1', status: 'pending', expiry_extended_by: TWO_DAYS } })
    const result = renderApi()

    await act(async () => {
      await expect(result.current.sendVerificationRequest('v1', submitPayload)).resolves.toMatchObject({
        status: 'pending',
      })
    })

    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining('Failed to persist extended expiry'),
      expect.objectContaining({ error: expect.any(Error) })
    )
  })
})

describe('useEvidenceApi - upload log context', () => {
  const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0])
  const mp4Bytes = Buffer.from([
    0,
    0,
    0,
    16,
    ...'ftyp'.split('').map((c) => c.charCodeAt(0)),
    ...'isom'.split('').map((c) => c.charCodeAt(0)),
    0,
    0,
    0,
    0,
  ])
  const unrecognizableBytes = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8])

  const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
  const mockStore: any = { bcsc: {}, bcscSecure: { deviceCode: 'test-device-code' } }

  const apiClient: any = {
    endpoints: { evidence: 'https://example.test/evidence' },
    get: jest.fn(),
    put: jest.fn().mockResolvedValue({ data: undefined }),
    post: jest.fn().mockResolvedValue({ data: undefined }),
    logger: mockLogger,
  }

  const renderApi = () => renderHook(() => useEvidenceApi(apiClient)).result

  beforeEach(() => {
    jest.clearAllMocks()
    apiClient.put.mockResolvedValue({ data: undefined })
    apiClient.post.mockResolvedValue({ data: undefined })
    ;(getAccount as jest.Mock).mockResolvedValue({ clientID: 'client-id', issuer: 'issuer' })
    jest.mocked(Bifold.useStore).mockReturnValue([mockStore as Bifold.State, jest.fn()])
  })

  it('attaches full binary context, sniffing the format from the buffer, for a document-kind photo binary upload', async () => {
    const result = renderApi()

    await act(async () => {
      await result.current.uploadPhotoEvidenceBinary('https://upload.test/photo', jpegBytes, 'document')
    })

    const [, , config] = apiClient.put.mock.calls[0]
    expect(config.uploadLogContext).toEqual({
      media_kind: 'document',
      media_stage: 'binary',
      media_bytes: jpegBytes.byteLength,
      media_format: 'image/jpeg',
    })
  })

  it('attaches media_kind "video" for a video binary upload', async () => {
    const result = renderApi()

    await act(async () => {
      await result.current.uploadVideoEvidenceBinary('https://upload.test/video', mp4Bytes)
    })

    const [, , config] = apiClient.put.mock.calls[0]
    expect(config.uploadLogContext).toEqual({
      media_kind: 'video',
      media_stage: 'binary',
      media_bytes: mp4Bytes.byteLength,
      media_format: 'video/mp4',
    })
  })

  // Android maps the axios timeout to OkHttp's total callTimeout, so the default API timeout must
  // not cut off a large upload that is still making progress.
  it('uses the longer evidence upload timeout for photo and video binary uploads', async () => {
    const result = renderApi()

    await act(async () => {
      await result.current.uploadPhotoEvidenceBinary('https://upload.test/photo', jpegBytes, 'image')
      await result.current.uploadVideoEvidenceBinary('https://upload.test/video', mp4Bytes)
    })

    expect(apiClient.put.mock.calls[0][2].timeout).toBe(EVIDENCE_UPLOAD_TIMEOUT_MS)
    expect(apiClient.put.mock.calls[1][2].timeout).toBe(EVIDENCE_UPLOAD_TIMEOUT_MS)
  })

  // The server answers a rejected upload with a JSON error body; an Accept limited to the media type turns that
  // into a bare 500 (#4763). Content-Type still names the media being sent.
  it('accepts a JSON error reply on photo and video binary uploads and keeps the media Content-Type', async () => {
    const result = renderApi()

    await act(async () => {
      await result.current.uploadPhotoEvidenceBinary('https://upload.test/photo', jpegBytes, 'image')
      await result.current.uploadVideoEvidenceBinary('https://upload.test/video', mp4Bytes)
    })

    expect(apiClient.put.mock.calls[0][2].headers).toEqual({
      Authorization: 'Bearer mock-pre-verification-jwt',
      'Content-Type': 'image/jpeg',
      Accept: 'application/json, */*',
    })
    expect(apiClient.put.mock.calls[1][2].headers).toEqual({
      Authorization: 'Bearer mock-pre-verification-jwt',
      'Content-Type': 'video/mp4',
      Accept: 'application/json, */*',
    })
  })

  it('omits media_format (not a placeholder) when the binary is unrecognizable, keeping the other fields', async () => {
    const result = renderApi()

    await act(async () => {
      await result.current.uploadPhotoEvidenceBinary('https://upload.test/photo', unrecognizableBytes, 'image')
    })

    const [, , config] = apiClient.put.mock.calls[0]
    expect(config.uploadLogContext).not.toHaveProperty('media_format')
    expect(config.uploadLogContext).toEqual({
      media_kind: 'image',
      media_stage: 'binary',
      media_bytes: unrecognizableBytes.byteLength,
    })
  })

  it('attaches metadata-stage context with content_length as media_bytes and a pass-through format for a photo', async () => {
    const result = renderApi()
    const payload = {
      label: 'front',
      content_type: 'image/jpeg',
      content_length: 12345,
      date: 0,
      sha256: 'sha',
    }

    await act(async () => {
      await result.current.uploadPhotoEvidenceMetadata(payload, 'image/heic')
    })

    const [, , config] = apiClient.post.mock.calls[0]
    expect(config.uploadLogContext).toEqual({
      media_kind: 'image',
      media_stage: 'metadata',
      media_bytes: 12345,
      media_format: 'image/heic',
    })
  })

  it('attaches metadata-stage context for a video', async () => {
    const result = renderApi()
    const payload = {
      content_type: 'video/mp4',
      content_length: 54321,
      date: 0,
      sha256: 'sha',
      duration: 10,
      prompts: [],
    }

    await act(async () => {
      await result.current.uploadVideoEvidenceMetadata(payload, 'video/mp4')
    })

    const [, , config] = apiClient.post.mock.calls[0]
    expect(config.uploadLogContext).toEqual({
      media_kind: 'video',
      media_stage: 'metadata',
      media_bytes: 54321,
      media_format: 'video/mp4',
    })
  })

  it('sums media_bytes across images and omits media_format for the multi-image document metadata call', async () => {
    const result = renderApi()
    const payload = {
      images: [
        { label: 'FRONT_SIDE', content_type: 'image/jpeg', content_length: 100, date: 0, sha256: 'a' },
        { label: 'BACK_SIDE', content_type: 'image/jpeg', content_length: 200, date: 0, sha256: 'b' },
      ],
    }

    await act(async () => {
      await result.current.sendEvidenceMetadata(payload)
    })

    const [, , config] = apiClient.post.mock.calls[0]
    expect(config.uploadLogContext).not.toHaveProperty('media_format')
    expect(config.uploadLogContext).toEqual({
      media_kind: 'document',
      media_stage: 'metadata',
      media_bytes: 300,
    })
  })
})

describe('useEvidenceApi - error handling opt-out', () => {
  const submitPayload = { upload_uris: ['u1'], sha256: 'sha' }
  const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
  const mockStore: any = { bcsc: {}, bcscSecure: { deviceCode: 'test-device-code' } }

  const apiClient: any = {
    endpoints: { evidence: 'https://example.test/evidence' },
    get: jest.fn(),
    put: jest.fn(),
    post: jest.fn(),
    delete: jest.fn(),
    logger: mockLogger,
  }

  const renderApi = () => renderHook(() => useEvidenceApi(apiClient)).result

  beforeEach(() => {
    jest.clearAllMocks()
    apiClient.put.mockResolvedValue({ data: { id: 'v1', status: 'pending' } })
    ;(getAccount as jest.Mock).mockResolvedValue({ clientID: 'client-id', issuer: 'issuer' })
    jest.mocked(Bifold.useStore).mockReturnValue([mockStore as Bifold.State, jest.fn()])
  })

  it('opts the submit PUT out of the global error handling; useEvidenceService owns its errors', async () => {
    const result = renderApi()

    await act(async () => {
      await result.current.sendVerificationRequest('v1', submitPayload)
    })

    expect(apiClient.put).toHaveBeenCalledWith(
      'https://example.test/evidence/v1/verifications/v1',
      submitPayload,
      expect.objectContaining({ skipBearerAuth: true, skipOnErrorHandler: true })
    )
  })

  it('opts the status GET out of the global error handling; useEvidenceService owns its errors', async () => {
    apiClient.get.mockResolvedValue({ data: { id: 'v1', status: 'pending' } })
    const result = renderApi()

    await act(async () => {
      await result.current.getVerificationRequestStatus('v1')
    })

    expect(apiClient.get).toHaveBeenCalledWith(
      'https://example.test/evidence/v1/verifications/v1',
      expect.objectContaining({ skipBearerAuth: true, skipOnErrorHandler: true })
    )
  })

  it('cancels a verification request with a pre-verification token and no global error handling', async () => {
    apiClient.delete.mockResolvedValue({ data: {} })
    const result = renderApi()

    await act(async () => {
      await result.current.cancelVerificationRequest('v1')
    })

    expect(apiClient.delete).toHaveBeenCalledWith('https://example.test/evidence/v1/verifications/v1', {
      headers: { Authorization: 'Bearer mock-pre-verification-jwt' },
      skipBearerAuth: true,
      skipOnErrorHandler: true,
      suppressStatusCodeLogs: [404],
    })
  })

  it('holds iOS background time for the prompts GET, which IAS treats like a submit', async () => {
    apiClient.get.mockResolvedValue({ data: { id: 'v1', prompts: [] } })
    const result = renderApi()

    await act(async () => {
      await result.current.getVerificationRequestPrompts('v1')
    })

    expect(apiClient.get).toHaveBeenCalledWith(
      'https://example.test/evidence/v1/verifications/v1/prompts',
      expect.objectContaining({ holdBackgroundTime: true })
    )
  })

  it('does not opt the status GET into background time', async () => {
    apiClient.get.mockResolvedValue({ data: { id: 'v1', status: 'pending' } })
    const result = renderApi()

    await act(async () => {
      await result.current.getVerificationRequestStatus('v1')
    })

    expect(apiClient.get.mock.calls[0][1]).not.toHaveProperty('holdBackgroundTime')
  })
})

describe('useEvidenceApi - no saved device code', () => {
  const apiClient: any = {
    endpoints: { evidence: 'https://example.test/evidence' },
    get: jest.fn(),
    put: jest.fn(),
    post: jest.fn(),
    logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
  }

  beforeEach(() => {
    jest.clearAllMocks()
    ;(getAccount as jest.Mock).mockResolvedValue({ clientID: 'client-id', issuer: 'issuer' })
    jest.mocked(Bifold.useStore).mockReturnValue([{ bcsc: {}, bcscSecure: {} } as unknown as Bifold.State, jest.fn()])
  })

  it('rejects a call that needs the device code without contacting IAS', async () => {
    const result = renderHook(() => useEvidenceApi(apiClient)).result

    await expect(result.current.getVerificationRequestStatus('v1')).rejects.toThrow('Device code is missing')
    expect(apiClient.get).not.toHaveBeenCalled()
  })
})
