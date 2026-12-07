/**
 * Send Video on a device that has lost its signing key. Upgraded iOS 27 users, mostly on new phones, reached
 * Send Video with no key in the keychain, so every pre-verification JWT failed with E_NO_KEYS_FOUND and every attempt
 * ended in 2412 "Problem Starting Video" until they set the app up again.
 *
 * Real BCSCApiClient, useEvidenceApi and useVideoPrompts, with IAS answered by the HTTP adapter. Key rotation has
 * its own tests (key-rotation.test.ts), so it is mocked at its boundary.
 */
import BCSCApiClient from '@/bcsc-theme/api/client'
import useApi from '@/bcsc-theme/api/hooks/useApi'
import useEvidenceApi from '@/bcsc-theme/api/hooks/useEvidenceApi'
import useVideoPrompts, { PromptsResult } from '@/bcsc-theme/hooks/useVideoPrompts'
import { rotateSigningKey } from '@/bcsc-theme/utils/key-rotation'
import { findMissingSetupError, resetSigningKeyRecoveryForTests } from '@/bcsc-theme/utils/signing-key-recovery'
import { getNativeErrorFields } from '@/errors/nativeErrorFields'
import { AppEventCode } from '@/events/appEventCode'
import { createReportProblemLokiPayload } from '@/utils/report-problem'
import * as Bifold from '@bifold/core'
import { act, renderHook } from '@testing-library/react-native'
import { AxiosError, AxiosHeaders, InternalAxiosRequestConfig } from 'axios'
import { createPreVerificationJWT, getAccount, getTokenWithDiagnostics } from 'react-native-bcsc-core'

jest.mock('@/bcsc-theme/api/hooks/useApi')
jest.mock('@/bcsc-theme/utils/key-rotation', () => ({ rotateSigningKey: jest.fn() }))
jest.mock('@/services/notifications/verificationReminders', () => ({
  cancelVerificationReminders: jest.fn(),
  scheduleVerificationReminders: jest.fn(),
}))
const mockSaveRegistration = jest.fn()
jest.mock('@/bcsc-theme/hooks/useSecureActions', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    updateDeviceCodes: jest.fn().mockResolvedValue(undefined),
    updateVerificationRequest: jest.fn().mockResolvedValue(undefined),
    saveRegistration: mockSaveRegistration,
  })),
}))
jest.mock('@bifold/core', () => ({
  ...jest.requireActual('@bifold/core'),
  useStore: jest.fn(),
  useServices: jest.fn(),
}))

const IAS = 'https://ias.example.test'
const PROMPTS = [
  { id: 1, prompt: 'Say your name' },
  { id: 2, prompt: 'Turn your head' },
]

/** The rejection iOS gives when signing finds no key, with the keychain census it carries. */
const noKeysError = () =>
  Object.assign(new Error('No keys available to sign the JWT.'), {
    code: 'E_NO_KEYS_FOUND',
    userInfo: {
      site: 'createPreVerificationJWT.select_key',
      keyCount: 0,
      census: { signingQuery: { status: -25300, count: 0 }, keyItems: { status: 0, count: 1, items: [] } },
    },
  })

const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }

const setup = ({ registrationCheck }: { registrationCheck: 'ok' | 'network-error' }) => {
  const client = new BCSCApiClient(IAS, logger as any)
  const calls: string[] = []

  client.client.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const call = `${config.method?.toUpperCase()} ${String(config.url).replace(IAS, '')}`
    calls.push(call)

    const respond = (status: number, data: unknown) => ({
      status,
      statusText: 'OK',
      data,
      headers: new AxiosHeaders(),
      config,
    })

    if (call.startsWith('GET ') && call.endsWith('/client-id')) {
      if (registrationCheck === 'network-error') {
        throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config, {})
      }
      return respond(200, { client_id: 'client-id' })
    }
    if (call.startsWith('POST ') && call.endsWith('/v1/verifications')) {
      return respond(201, { id: 'VR-1', sha256: 'sha', prompts: PROMPTS })
    }
    throw new Error(`unexpected request ${call}`)
  }

  jest
    .mocked(Bifold)
    .useStore.mockReturnValue([{ bcsc: { prompts: [] }, bcscSecure: { deviceCode: 'device-code' } }, jest.fn()] as any)
  jest.mocked(Bifold).useServices.mockReturnValue([logger] as any)
  jest.mocked(useApi).mockImplementation(() => ({ evidence: useEvidenceApi(client) }) as any)

  const { result } = renderHook(() => useVideoPrompts())

  const startVideo = async (): Promise<PromptsResult> => {
    let outcome!: PromptsResult
    await act(async () => {
      outcome = await result.current.refreshPrompts()
    })
    return outcome
  }

  return { startVideo, calls }
}

describe('useVideoPrompts with a missing signing key', () => {
  beforeEach(() => {
    resetSigningKeyRecoveryForTests()
    mockSaveRegistration.mockResolvedValue(undefined)
    jest.mocked(getAccount).mockResolvedValue({ clientID: 'client-id', issuer: IAS } as any)
    jest.mocked(getTokenWithDiagnostics).mockResolvedValue({ token: { token: 'registration-token' } as any })
    jest.mocked(rotateSigningKey).mockResolvedValue({ status: 'rotated', confirmed: true, newKeyRemains: true })
    // The key is missing for the first signature only: the replacement signs the retry
    jest.mocked(createPreVerificationJWT).mockRejectedValueOnce(noKeysError())
  })

  it('replaces the key and starts the video', async () => {
    const { startVideo, calls } = setup({ registrationCheck: 'ok' })

    const outcome = await startVideo()

    expect(outcome).toEqual({ ready: true })
    expect(rotateSigningKey).toHaveBeenCalledTimes(1)
    expect(calls).toEqual([
      expect.stringMatching(/^GET .*\/client-id$/),
      expect.stringMatching(/^POST .*\/v1\/verifications$/),
    ])
  })

  it('still shows 2412 when IAS cannot be reached, with the reason and keychain census in the report', async () => {
    const { startVideo } = setup({ registrationCheck: 'network-error' })

    const outcome = await startVideo()

    if (outcome.ready || outcome.discarded) {
      throw new Error('expected the prompts to fail')
    }
    expect(outcome.error.appEvent).toBe(AppEventCode.VIDEO_PROMPTS_MISSING)
    expect(getNativeErrorFields(outcome.error)).toMatchObject({
      native_code: 'E_NO_KEYS_FOUND',
      native_site: 'createPreVerificationJWT.select_key',
    })
    expect(rotateSigningKey).not.toHaveBeenCalled()

    // What a "Report a problem" from the 2412 modal sends
    const { streams } = createReportProblemLokiPayload('TEST-0001', {
      title: 'Problem Starting Video',
      description: '',
      code: outcome.error.code,
      error: outcome.error,
    } as any)
    const report = JSON.parse(streams[0].values[0][1])
    expect(report).toMatchObject({
      error_app_event: AppEventCode.VIDEO_PROMPTS_MISSING,
      native_code: 'E_NO_KEYS_FOUND',
      signing_key_recovery: 'registration_check_failed',
    })
    expect(JSON.stringify(report.error_json)).toContain('"census"')
  })

  it('leads to setting up again when the phone has no registration to replace the key with', async () => {
    // As after a move to a new phone: the registration token is stored for this device only, so it stays behind
    jest.mocked(getTokenWithDiagnostics).mockResolvedValue({
      token: null,
      diagnostic: '-25300 (The specified item could not be found in the keychain.)',
    })
    const { startVideo, calls } = setup({ registrationCheck: 'ok' })

    const outcome = await startVideo()

    if (outcome.ready || outcome.discarded) {
      throw new Error('expected the prompts to fail')
    }
    expect(findMissingSetupError(outcome.error)).toMatchObject({ appEvent: AppEventCode.NO_SIGNING_KEYS })
    expect(calls).toEqual([])
    expect(rotateSigningKey).not.toHaveBeenCalled()
  })

  it('keeps 2412, rather than offering to set up again, when the keychain could not be read', async () => {
    // iOS resolves a failed keychain read without a token, as it does a token it does not hold
    jest.mocked(getTokenWithDiagnostics).mockResolvedValue({
      token: null,
      diagnostic: '-25308 (User interaction is not allowed.)',
    })
    const { startVideo, calls } = setup({ registrationCheck: 'ok' })

    const outcome = await startVideo()

    if (outcome.ready || outcome.discarded) {
      throw new Error('expected the prompts to fail')
    }
    expect(outcome.error.appEvent).toBe(AppEventCode.VIDEO_PROMPTS_MISSING)
    expect(outcome.error.getChainedContext()).toMatchObject({ signing_key_recovery: 'registration_unreadable' })
    expect(findMissingSetupError(outcome.error)).toBeUndefined()
    expect(calls).toEqual([])
    expect(rotateSigningKey).not.toHaveBeenCalled()
  })
})
