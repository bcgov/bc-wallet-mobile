import { EXPIRED_JWT, UNEXPIRED_JWT } from '@/bcsc-theme/utils/__fixtures__/jwt'
import { renderHook } from '@testing-library/react-native'
import React from 'react'
import { getAccount, getToken, TokenType } from 'react-native-bcsc-core'
import * as DeviceInfo from 'react-native-device-info'
import { useCreateSystemChecks } from './useCreateSystemChecks'
import { SystemCheckScope } from './useSystemChecks'

jest.mock('@/bcsc-theme/api/hooks/useFactoryReset')

// --------------------
// Mock functions
// --------------------
export const mockUseTranslation = jest.fn()
export const mockUseStore = jest.fn()
export const mockUseServices = jest.fn()
export const mockUseBCSCApiClientState = jest.fn()
export const mockUseTokenApi = jest.fn()
export const mockUseConfigApi = jest.fn()
export const mockUseEvidenceApi = jest.fn()
export const mockUseRegistrationApi = jest.fn()
export const mockUseRegistrationService = jest.fn()
export const mockUseEvidenceService = jest.fn()
export const mockUseNavigation = jest.fn()
export const mockUseNavigationContainer = jest.fn()
export const mockGetBundleId = jest.fn()
export const mockUseServerStatus = jest.fn()
export const mockSaveRegistration = jest.fn()
export const mockRotateSigningKey = jest.fn()

// --------------------
// External hooks
// --------------------
jest.mock('@bifold/core', () => ({
  useStore: () => mockUseStore(),
  useServices: () => mockUseServices(),
  TOKENS: {
    UTIL_LOGGER: 'UTIL_LOGGER',
  },
}))

jest.mock('@/bcsc-theme/hooks/useBCSCApiClient', () => ({
  useBCSCApiClientState: () => mockUseBCSCApiClientState(),
}))

// The tokens come from the mocked store; only the registration write is replaced
jest.mock('@/bcsc-theme/state/tokens/useTokens', () => {
  const { selectTokens } = jest.requireActual('@/bcsc-theme/state/tokens/selectors')
  return { useTokens: () => ({ ...selectTokens(mockUseStore()[0]), saveRegistration: mockSaveRegistration }) }
})
jest.mock('@/bcsc-theme/state/bcsc-credential/useBCSCCredential', () => {
  const credential = { credentialMetadata: undefined, replaceCredentialMetadataIfUnchanged: jest.fn() }
  return { useBCSCCredential: () => credential }
})

jest.mock('@/bcsc-theme/state/developer-settings/useDeveloperSettings', () => ({
  useDeveloperSettings: () => ({ environment: mockUseStore()[0].developer.environment }),
}))

jest.mock('@/bcsc-theme/utils/key-rotation', () => ({
  rotateSigningKey: (...args: unknown[]) => mockRotateSigningKey(...args),
}))

jest.mock('@/bcsc-theme/api/hooks/useTokenApi', () => () => mockUseTokenApi())
jest.mock('../api/hooks/useConfigApi', () => () => mockUseConfigApi())
jest.mock('../api/hooks/useEvidenceApi', () => () => mockUseEvidenceApi())
jest.mock('../api/hooks/useRegistrationApi', () => () => mockUseRegistrationApi())
jest.mock('../services/hooks/useRegistrationService', () => ({
  useRegistrationService: () => mockUseRegistrationService(),
}))
jest.mock('../services/hooks/useEvidenceService', () => ({
  useEvidenceService: () => mockUseEvidenceService(),
}))

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockUseNavigation(),
  createNavigatorFactory: jest.fn(),
}))

jest.mock('@/contexts/NavigationContainerContext', () => ({
  navigationRef: { isReady: () => false, getCurrentRoute: () => undefined },
  useNavigationContainer: () => mockUseNavigationContainer(),
}))

// --------------------
// System checks
// --------------------
jest.mock('@/services/system-checks/AnalyticsSystemCheck', () => ({
  AnalyticsSystemCheck: class AnalyticsSystemCheck {
    args: unknown[]
    constructor(...args: unknown[]) {
      this.args = args
    }
  },
}))

jest.mock('@/bcsc-theme/contexts/ServerStatusContext', () => ({
  useServerStatus: () => mockUseServerStatus(),
}))

jest.mock('@/services/system-checks/UpdateAppSystemCheck', () => ({
  UpdateAppSystemCheck: class UpdateAppSystemCheck {},
}))

jest.mock('@/services/system-checks/UpdateDeviceRegistrationSystemCheck', () => ({
  UpdateDeviceRegistrationSystemCheck: class UpdateDeviceRegistrationSystemCheck {
    args: [unknown, () => Promise<unknown>, () => void, unknown]
    registeredBuild: unknown
    updateRegistration: () => Promise<unknown>
    registerCurrentBuild: () => void
    utils: unknown

    constructor(...args: [unknown, () => Promise<unknown>, () => void, unknown]) {
      this.args = args
      ;[this.registeredBuild, this.updateRegistration, this.registerCurrentBuild, this.utils] = args
    }
  },
}))

jest.mock('@/services/system-checks/KeyRotationSystemCheck', () => ({
  KeyRotationSystemCheck: class KeyRotationSystemCheck {
    args: [() => boolean, unknown, unknown, () => void, unknown]
    deferForPendingRegistrationUpdate: () => boolean
    lastRotationAttemptAt: unknown
    rotate: unknown
    recordKeyRotationAttempt: () => void
    utils: unknown

    constructor(...args: [() => boolean, unknown, unknown, () => void, unknown]) {
      this.args = args
      ;[
        this.deferForPendingRegistrationUpdate,
        this.lastRotationAttemptAt,
        this.rotate,
        this.recordKeyRotationAttempt,
        this.utils,
      ] = args
    }
  },
}))

jest.mock('@/services/system-checks/EventReasonAlertsSystemCheck', () => ({
  EventReasonAlertsSystemCheck: class EventReasonAlertsSystemCheck {},
}))

jest.mock('@/services/system-checks/InstallIdSystemCheck', () => ({
  InstallIdSystemCheck: class InstallIdSystemCheck {},
}))

jest.mock('@/services/system-checks/ServerClockSkewSystemCheck', () => ({
  ServerClockSkewSystemCheck: class ServerClockSkewSystemCheck {},
}))

jest.mock('@/services/system-checks/TermsOfUseSystemCheck', () => ({
  TermsOfUseSystemCheck: class TermsOfUseSystemCheck {
    args: unknown[]
    constructor(...args: unknown[]) {
      this.args = args
    }
  },
}))

jest.mock('@/services/system-checks/VerificationSessionExpiredSystemCheck', () => ({
  VerificationSessionExpiredSystemCheck: class VerificationSessionExpiredSystemCheck {
    getDeviceCodeExpiry: () => Promise<Date | null>
    requestWithDeviceCode: (() => Promise<unknown>) | undefined

    constructor(
      getDeviceCodeExpiry: () => Promise<Date | null>,
      requestWithDeviceCode: (() => Promise<unknown>) | undefined
    ) {
      this.getDeviceCodeExpiry = getDeviceCodeExpiry
      this.requestWithDeviceCode = requestWithDeviceCode
    }
  },
}))

jest.mock('@/services/system-checks/VerificationRequestStatusSystemCheck', () => ({
  VerificationRequestStatusSystemCheck: class VerificationRequestStatusSystemCheck {
    getVerificationRequestStatus: () => Promise<unknown>
    checkDeviceCodeStatus: () => Promise<unknown>
    recordVerificationRequestStatus: (status: string, statusMessage?: string) => void
    utils: unknown

    constructor(
      getVerificationRequestStatus: () => Promise<unknown>,
      checkDeviceCodeStatus: () => Promise<unknown>,
      recordVerificationRequestStatus: (status: string, statusMessage?: string) => void,
      utils: unknown
    ) {
      this.getVerificationRequestStatus = getVerificationRequestStatus
      this.checkDeviceCodeStatus = checkDeviceCodeStatus
      this.recordVerificationRequestStatus = recordVerificationRequestStatus
      this.utils = utils
    }
  },
}))

jest.mock('@/services/system-checks/PendingVerificationRecoverySystemCheck', () => ({
  PendingVerificationRecoverySystemCheck: class PendingVerificationRecoverySystemCheck {
    checkVerificationStatus: () => Promise<boolean>
    recordVerificationRequestStatus: (status: string, statusMessage?: string) => void
    utils: unknown

    constructor(
      checkVerificationStatus: () => Promise<boolean>,
      recordVerificationRequestStatus: (status: string, statusMessage?: string) => void,
      utils: unknown
    ) {
      this.checkVerificationStatus = checkVerificationStatus
      this.recordVerificationRequestStatus = recordVerificationRequestStatus
      this.utils = utils
    }
  },
}))

jest.mock('@/bcsc-theme/components/AppBanner', () => ({
  BCSCBanner: {
    IAS_SERVER_UNAVAILABLE: 'IASServerUnavailableBanner',
    IAS_SERVER_NOTIFICATION: 'IASServerNotificationBanner',
  },
}))

jest.mock('@/store', () => ({
  BCDispatchAction: {
    SET_INSTALL_ID: 'bcsc/setInstallId',
    SET_REGISTERED_BUILD: 'bcsc/setRegisteredBuild',
    KEY_ROTATION_ATTEMPTED: 'bcsc/keyRotationAttempted',
    VERIFICATION_STATUS_RECEIVED: 'bcsc/verificationStatusReceived',
    UPDATE_ACCEPTED_TERMS_OF_USE_VERSION: 'bcsc/updateAcceptedTermsOfUseVersion',
  },
}))

describe('useGetSystemChecks', () => {
  beforeEach(() => {
    jest.resetAllMocks()
    mockUseServerStatus.mockReturnValue({
      serverStatus: null,
      refresh: jest.fn().mockResolvedValue({ serverStatus: null }),
    })
    mockUseRegistrationService.mockImplementation(
      jest.requireActual('../services/hooks/useRegistrationService').useRegistrationService
    )
  })

  describe('STARTUP scope', () => {
    describe('isReady', () => {
      it('should be ready when all flags ready', () => {
        jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
        mockUseStore.mockReturnValue([
          {
            stateLoaded: true,
            developer: {
              environment: {
                analyticsAppId: 'test-app-id',
              },
            },
            bcsc: {
              analyticsOptIn: true,
            },
            bcscSecure: {
              isHydrated: true,
            },
          },
          jest.fn(),
        ])

        mockUseServices.mockReturnValue([{ info: jest.fn(), error: jest.fn() }])

        mockUseBCSCApiClientState.mockReturnValue({ client: {}, isClientReady: true })

        mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })

        mockGetBundleId.mockReturnValue('ca.bc.gov.id.servicescard')

        jest.spyOn(React, 'useContext').mockReturnValue({ account: {} })

        const { result } = renderHook(() => useCreateSystemChecks())

        expect(result.current[SystemCheckScope.STARTUP].isReady).toBe(true)
      })
    })

    describe('getSystemChecks', () => {
      beforeEach(() => {
        // Provider has a status cached, so the clock-skew / update checks are included.
        mockUseServerStatus.mockReturnValue({
          serverStatus: { serverTimestamp: new Date() },
          refresh: jest.fn(),
        })
      })

      it('should return the correct system checks for STARTUP scope', async () => {
        jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
        mockUseStore.mockReturnValue([
          {
            stateLoaded: true,
            developer: {
              environment: {
                analyticsAppId: 'test-app-id',
              },
            },
            bcsc: {
              analyticsOptIn: true,
            },
            bcscSecure: {
              isHydrated: true,
            },
          },
          jest.fn(),
        ])

        mockUseServices.mockReturnValue([{ info: jest.fn(), error: jest.fn() }])

        mockUseBCSCApiClientState.mockReturnValue({ client: {}, isClientReady: true })

        mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })

        mockGetBundleId.mockReturnValue('ca.bc.gov.id.servicescard')

        jest.spyOn(React, 'useContext').mockReturnValue({ account: {} })

        mockUseConfigApi.mockReturnValue({
          getServerStatus: jest.fn().mockReturnValue({ serverTimestamp: new Date() }),
        })

        const { result } = renderHook(() => useCreateSystemChecks())

        const systemChecks = await result.current[SystemCheckScope.STARTUP].getSystemChecks()

        expect(systemChecks).toHaveLength(4) // InstallIdSystemCheck, AnalyticsSystemCheck, ServerClockSkewSystemCheck, UpdateAppSystemCheck
        expect(systemChecks[0].constructor.name).toBe('InstallIdSystemCheck')
        expect(systemChecks[1].constructor.name).toBe('AnalyticsSystemCheck')
        expect(systemChecks[2].constructor.name).toBe('ServerClockSkewSystemCheck')
        expect(systemChecks[3].constructor.name).toBe('UpdateAppSystemCheck')
      })

      it('should not include UpdateAppSystemCheck for non-BCSC builds', async () => {
        jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.bad')
        mockUseStore.mockReturnValue([
          {
            stateLoaded: true,
            developer: {
              environment: {
                analyticsAppId: 'test-app-id',
              },
            },
            bcsc: {
              analyticsOptIn: true,
            },
            bcscSecure: {
              isHydrated: true,
            },
          },
          jest.fn(),
        ])

        mockUseServices.mockReturnValue([{ info: jest.fn(), error: jest.fn() }])

        mockUseBCSCApiClientState.mockReturnValue({ client: {}, isClientReady: true })

        mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })

        mockGetBundleId.mockReturnValue('ca.bc.gov.BCWallet')

        jest.spyOn(React, 'useContext').mockReturnValue({ account: {} })

        mockUseConfigApi.mockReturnValue({
          getServerStatus: jest.fn().mockReturnValue({ serverTimestamp: new Date() }),
        })

        const { result } = renderHook(() => useCreateSystemChecks())

        const systemChecks = await result.current[SystemCheckScope.STARTUP].getSystemChecks()

        expect(systemChecks).toHaveLength(3) // InstallIdSystemCheck, AnalyticsSystemCheck, ServerClockSkewSystemCheck
        expect(systemChecks[0].constructor.name).toBe('InstallIdSystemCheck')
        expect(systemChecks[1].constructor.name).toBe('AnalyticsSystemCheck')
        expect(systemChecks[2].constructor.name).toBe('ServerClockSkewSystemCheck')
      })

      it('omits the clock-skew and update checks when the server status is unknown', async () => {
        mockUseServerStatus.mockReturnValue({
          serverStatus: null,
          refresh: jest.fn().mockResolvedValue({ serverStatus: null }),
        })
        jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
        mockUseStore.mockReturnValue([
          { stateLoaded: true, developer: { environment: {} }, bcsc: {}, bcscSecure: { isHydrated: true } },
          jest.fn(),
        ])
        mockUseServices.mockReturnValue([{ info: jest.fn(), error: jest.fn() }])
        mockUseBCSCApiClientState.mockReturnValue({ client: {}, isClientReady: true })
        mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })
        jest.spyOn(React, 'useContext').mockReturnValue({ account: {} })
        mockUseConfigApi.mockReturnValue({ getServerStatus: jest.fn() })

        const { result } = renderHook(() => useCreateSystemChecks())
        const systemChecks = await result.current[SystemCheckScope.STARTUP].getSystemChecks()

        expect(systemChecks.map((c) => c.constructor.name)).toEqual(['InstallIdSystemCheck', 'AnalyticsSystemCheck'])
      })

      it('forces a fresh fetch when no status is cached yet, instead of skipping the update/clock-skew checks', async () => {
        // Simulates the provider's own initial fetch not having resolved yet: refresh({ force:
        // true }) is what actually waits for the network call. Without `force`, refresh() would
        // just hand back the same null it started with and these checks would be silently skipped
        // for the whole session (STARTUP only runs once).
        const refresh = jest.fn().mockResolvedValue({ serverStatus: { serverTimestamp: new Date() } })
        mockUseServerStatus.mockReturnValue({ serverStatus: null, refresh })
        jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
        mockUseStore.mockReturnValue([
          { stateLoaded: true, developer: { environment: {} }, bcsc: {}, bcscSecure: { isHydrated: true } },
          jest.fn(),
        ])
        mockUseServices.mockReturnValue([{ info: jest.fn(), error: jest.fn() }])
        mockUseBCSCApiClientState.mockReturnValue({ client: {}, isClientReady: true })
        mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })
        jest.spyOn(React, 'useContext').mockReturnValue({ account: {} })
        mockUseConfigApi.mockReturnValue({ getServerStatus: jest.fn() })

        const { result } = renderHook(() => useCreateSystemChecks())
        const systemChecks = await result.current[SystemCheckScope.STARTUP].getSystemChecks()

        expect(refresh).toHaveBeenCalledWith({ force: true })
        expect(systemChecks.map((c) => c.constructor.name)).toEqual([
          'InstallIdSystemCheck',
          'AnalyticsSystemCheck',
          'ServerClockSkewSystemCheck',
          'UpdateAppSystemCheck',
        ])
      })

      it('does not call refresh at all when a status is already cached', async () => {
        const refresh = jest.fn()
        mockUseServerStatus.mockReturnValue({ serverStatus: { serverTimestamp: new Date() }, refresh })
        jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
        mockUseStore.mockReturnValue([
          { stateLoaded: true, developer: { environment: {} }, bcsc: {}, bcscSecure: { isHydrated: true } },
          jest.fn(),
        ])
        mockUseServices.mockReturnValue([{ info: jest.fn(), error: jest.fn() }])
        mockUseBCSCApiClientState.mockReturnValue({ client: {}, isClientReady: true })
        mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })
        jest.spyOn(React, 'useContext').mockReturnValue({ account: {} })
        mockUseConfigApi.mockReturnValue({ getServerStatus: jest.fn() })

        const { result } = renderHook(() => useCreateSystemChecks())
        await result.current[SystemCheckScope.STARTUP].getSystemChecks()

        expect(refresh).not.toHaveBeenCalled()
      })
    })

    describe('getForegroundSystemChecks', () => {
      const renderWithClient = (client: unknown) => {
        const refresh = jest.fn().mockResolvedValue({ serverStatus: { serverTimestamp: new Date() } })
        mockUseServerStatus.mockReturnValue({ serverStatus: { serverTimestamp: new Date() }, refresh })
        jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
        mockUseStore.mockReturnValue([
          { stateLoaded: true, developer: { environment: {} }, bcsc: {}, bcscSecure: { isHydrated: true } },
          jest.fn(),
        ])
        mockUseServices.mockReturnValue([{ info: jest.fn(), error: jest.fn() }])
        mockUseBCSCApiClientState.mockReturnValue({ client, isClientReady: Boolean(client) })
        mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })
        jest.spyOn(React, 'useContext').mockReturnValue({ account: {} })
        mockUseConfigApi.mockReturnValue({ getServerStatus: jest.fn() })

        const { result } = renderHook(() => useCreateSystemChecks())
        return { refresh, systemChecks: result.current }
      }

      it('re-checks the clock against a fresh server time', async () => {
        const { refresh, systemChecks } = renderWithClient({})

        const checks = await systemChecks[SystemCheckScope.STARTUP].getForegroundSystemChecks?.()

        expect(refresh).toHaveBeenCalledWith({ force: true })
        expect(checks?.map((c) => c.constructor.name)).toEqual(['ServerClockSkewSystemCheck'])
      })

      it('has nothing to check before the API client exists', async () => {
        const { systemChecks } = renderWithClient(null)

        await expect(systemChecks[SystemCheckScope.STARTUP].getForegroundSystemChecks?.()).resolves.toEqual([])
      })

      it('is only defined for the startup scope', () => {
        const { systemChecks } = renderWithClient({})

        expect(systemChecks[SystemCheckScope.MAIN_STACK].getForegroundSystemChecks).toBeUndefined()
        expect(systemChecks[SystemCheckScope.VERIFY].getForegroundSystemChecks).toBeUndefined()
      })
    })
  })

  describe('MAIN_STACK scope', () => {
    describe('isReady', () => {
      it('should be ready when all flags ready ', () => {
        jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
        mockUseStore.mockReturnValue([
          {
            stateLoaded: true,
            developer: {
              environment: {
                analyticsAppId: 'test-app-id',
              },
            },
            bcsc: {
              analyticsOptIn: true,
            },
            bcscSecure: {
              isHydrated: true,
            },
          },
          jest.fn(),
        ])

        mockUseServices.mockReturnValue([{ info: jest.fn(), error: jest.fn() }])

        mockUseBCSCApiClientState.mockReturnValue({ client: {}, isClientReady: true })

        mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })

        mockGetBundleId.mockReturnValue('ca.bc.gov.id.servicescard')

        jest.spyOn(React, 'useContext').mockReturnValue({ account: { account_expiration_date: new Date() } })

        const { result } = renderHook(() => useCreateSystemChecks())

        expect(result.current[SystemCheckScope.MAIN_STACK].isReady).toBe(true)
      })
    })

    describe('sessionKey', () => {
      const renderWithSecure = (bcscSecure: object) => {
        jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
        mockUseStore.mockReturnValue([
          {
            stateLoaded: true,
            developer: { environment: { analyticsAppId: 'test-app-id' } },
            bcsc: { analyticsOptIn: true },
            bcscSecure: { isHydrated: true, ...bcscSecure },
          },
          jest.fn(),
        ])
        mockUseServices.mockReturnValue([{ info: jest.fn(), error: jest.fn() }])
        mockUseBCSCApiClientState.mockReturnValue({ client: {}, isClientReady: true })
        mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })
        // The hook reads the account and error-alert contexts; neither decides the key
        jest.spyOn(React, 'useContext').mockReturnValue({})

        return renderHook(() => useCreateSystemChecks())
      }

      const mainStackKey = (bcscSecure: object) =>
        renderWithSecure(bcscSecure).result.current[SystemCheckScope.MAIN_STACK].sessionKey

      const expiresAt = new Date('2026-11-26T00:00:00.000Z')
      const laterExpiresAt = new Date('2026-11-27T00:00:00.000Z')
      const deviceCodes = { deviceCode: 'device-code', userCode: 'user-code', deviceCodeExpiresAt: expiresAt }

      it('runs the main stack batch once per session, and once more when the user verifies', () => {
        expect(mainStackKey({ hasCredentialRecord: false })).toBe('MAIN_STACK:unverified')
        expect(mainStackKey({ hasCredentialRecord: true })).toBe('MAIN_STACK:verified')
      })

      it('gives each submitted verification request a batch of its own', () => {
        const first = mainStackKey({ hasCredentialRecord: false, verificationRequestId: 'req-1', ...deviceCodes })
        // "Verify a different way": a second request under the same device authorization
        const second = mainStackKey({ hasCredentialRecord: false, verificationRequestId: 'req-2', ...deviceCodes })

        expect(first).toBe('MAIN_STACK:unverified:RequestStatus:req-1')
        expect(second).toBe('MAIN_STACK:unverified:RequestStatus:req-2')
      })

      it('gives each device authorization awaiting recovery a batch of its own, named by its expiry', () => {
        const first = mainStackKey({ hasCredentialRecord: false, ...deviceCodes })
        const second = mainStackKey({ hasCredentialRecord: false, ...deviceCodes, deviceCodeExpiresAt: laterExpiresAt })

        expect(first).toBe(`MAIN_STACK:unverified:PendingRecovery:${expiresAt.getTime()}`)
        expect(second).toBe(`MAIN_STACK:unverified:PendingRecovery:${laterExpiresAt.getTime()}`)
      })

      it('never puts the device or user code in the key', () => {
        const keys = [
          mainStackKey({ hasCredentialRecord: false, ...deviceCodes }),
          mainStackKey({ hasCredentialRecord: false, verificationRequestId: 'req-1', ...deviceCodes }),
        ]

        expect(keys.join()).not.toContain('device-code')
        expect(keys.join()).not.toContain('user-code')
      })

      it('still keys a device authorization whose expiry was never recorded apart from having nothing to check', () => {
        expect(mainStackKey({ hasCredentialRecord: false, deviceCode: 'device-code', userCode: 'user-code' })).toBe(
          'MAIN_STACK:unverified:PendingRecovery:'
        )
      })

      it('keeps the one verified key whatever request data is still held', () => {
        expect(mainStackKey({ hasCredentialRecord: true, verificationRequestId: 'req-1', ...deviceCodes })).toBe(
          'MAIN_STACK:verified'
        )
      })

      it('leaves the startup and verify scopes to run once per mount', () => {
        const { result } = renderWithSecure({ hasCredentialRecord: false })

        expect(result.current[SystemCheckScope.STARTUP].sessionKey).toBeUndefined()
        expect(result.current[SystemCheckScope.VERIFY].sessionKey).toBeUndefined()
      })
    })

    describe('decidesHomeCard', () => {
      const renderWithSecure = (bcscSecure: object) => {
        jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
        mockUseStore.mockReturnValue([
          {
            stateLoaded: true,
            developer: { environment: { analyticsAppId: 'test-app-id' } },
            bcsc: { analyticsOptIn: true },
            bcscSecure: { isHydrated: true, ...bcscSecure },
          },
          jest.fn(),
        ])
        mockUseServices.mockReturnValue([{ info: jest.fn(), error: jest.fn() }])
        mockUseBCSCApiClientState.mockReturnValue({ client: {}, isClientReady: true })
        mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })
        jest.spyOn(React, 'useContext').mockReturnValue({})

        return renderHook(() => useCreateSystemChecks()).result.current[SystemCheckScope.MAIN_STACK].decidesHomeCard
      }

      it('is false for an unverified user with nothing submitted, whose batch is the Terms of Use fetch', () => {
        expect(renderWithSecure({ hasCredentialRecord: false })).toBe(false)
      })

      it('is true while a verification request can resolve', () => {
        expect(renderWithSecure({ hasCredentialRecord: false, verificationRequestId: 'req-1' })).toBe(true)
      })

      it('is true while a pending verification can be recovered from its device codes', () => {
        expect(renderWithSecure({ hasCredentialRecord: false, deviceCode: 'device', userCode: 'user' })).toBe(true)
      })

      it('is false for a verified user, who has no request left to check', () => {
        expect(renderWithSecure({ hasCredentialRecord: true, verificationRequestId: 'req-1' })).toBe(false)
      })
    })

    describe('getSystemChecks', () => {
      it('should return the correct system checks for MAIN_STACK scope', async () => {
        jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
        mockUseStore.mockReturnValue([
          {
            stateLoaded: true,
            developer: {
              environment: {
                analyticsAppId: 'test-app-id',
              },
            },
            bcsc: {
              analyticsOptIn: true,
              selectedNickname: 'Test Device',
            },
            bcscSecure: {
              isHydrated: true,
              hasCredentialRecord: true,
              refreshToken: UNEXPIRED_JWT,
              registrationAccessToken: 'test-registration-token',
            },
          },
          jest.fn(),
        ])

        mockUseServices.mockReturnValue([{ info: jest.fn(), error: jest.fn() }])

        mockUseBCSCApiClientState.mockReturnValue({ client: {}, isClientReady: true })

        mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })

        mockGetBundleId.mockReturnValue('ca.bc.gov.id.servicescard')

        jest.spyOn(React, 'useContext').mockReturnValue({ account: { account_expiration_date: new Date() } })

        mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn() })
        mockUseRegistrationApi.mockReturnValue({})
        mockUseConfigApi.mockReturnValue({ getTermsOfUse: jest.fn() })

        const { result } = renderHook(() => useCreateSystemChecks())

        const systemChecks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()

        expect(systemChecks).toHaveLength(5)
        expect(systemChecks[0].constructor.name).toBe('EventReasonAlertsSystemCheck')
        expect(systemChecks[1].constructor.name).toBe('RefreshTokenExpiredSystemCheck')
        expect(systemChecks[1].runCheck()).toBe(true)
        expect(systemChecks[2].constructor.name).toBe('TermsOfUseSystemCheck')
        expect(systemChecks[3].constructor.name).toBe('UpdateDeviceRegistrationSystemCheck')
        expect(systemChecks[4].constructor.name).toBe('KeyRotationSystemCheck')
      })

      it('skips the id-token-backed checks for a verified user whose refresh token has expired (#4654)', async () => {
        jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
        mockUseStore.mockReturnValue([
          {
            stateLoaded: true,
            developer: {
              environment: {
                analyticsAppId: 'test-app-id',
              },
            },
            bcsc: {
              analyticsOptIn: true,
              selectedNickname: 'Test Device',
            },
            bcscSecure: {
              isHydrated: true,
              hasCredentialRecord: true,
              refreshToken: EXPIRED_JWT,
              registrationAccessToken: 'test-registration-token',
            },
          },
          jest.fn(),
        ])

        mockUseServices.mockReturnValue([{ info: jest.fn(), error: jest.fn() }])

        mockUseBCSCApiClientState.mockReturnValue({ client: {}, isClientReady: true })

        mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })

        mockGetBundleId.mockReturnValue('ca.bc.gov.id.servicescard')

        jest.spyOn(React, 'useContext').mockReturnValue({ account: { account_expiration_date: new Date() } })

        mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn() })
        mockUseRegistrationApi.mockReturnValue({})
        mockUseConfigApi.mockReturnValue({ getTermsOfUse: jest.fn() })

        const { result } = renderHook(() => useCreateSystemChecks())

        const systemChecks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()
        const names = systemChecks.map((check) => check.constructor.name)

        expect(names).not.toContain('EventReasonAlertsSystemCheck')
        expect(names).toContain('RefreshTokenExpiredSystemCheck')
        expect(systemChecks[names.indexOf('RefreshTokenExpiredSystemCheck')].runCheck()).toBe(false)
      })

      it('skips the id-token / account checks for an unverified user but still runs Terms of Use', async () => {
        jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
        mockUseStore.mockReturnValue([
          {
            stateLoaded: true,
            developer: {
              environment: {
                analyticsAppId: 'test-app-id',
              },
            },
            bcsc: {
              analyticsOptIn: true,
            },
            bcscSecure: {
              isHydrated: true,
              hasCredentialRecord: false,
            },
          },
          jest.fn(),
        ])

        mockUseServices.mockReturnValue([{ info: jest.fn(), error: jest.fn() }])
        mockUseBCSCApiClientState.mockReturnValue({ client: {}, isClientReady: true })
        mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })
        mockGetBundleId.mockReturnValue('ca.bc.gov.id.servicescard')
        // Unverified users have no loaded account
        jest.spyOn(React, 'useContext').mockReturnValue({ account: null })
        mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn() })
        mockUseRegistrationApi.mockReturnValue({})
        mockUseConfigApi.mockReturnValue({ getTermsOfUse: jest.fn() })

        const { result } = renderHook(() => useCreateSystemChecks())

        const systemChecks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()
        const names = systemChecks.map((check) => check.constructor.name)

        // Token-dependent checks would call getIdToken (which surfaces a user-facing
        // "token null" error for unverified users), so they are skipped — but the
        // account-independent Terms of Use check still runs.
        expect(names).toContain('TermsOfUseSystemCheck')
        expect(names).not.toContain('EventReasonAlertsSystemCheck')
        expect(names).not.toContain('RefreshTokenExpiredSystemCheck')
        expect(names).not.toContain('AccountExpiryWarningBannerSystemCheck')
        // No chosen nickname / registration token yet, so there's nothing to re-register — the
        // device-registration update check is skipped (otherwise it throws "No client name found").
        expect(names).not.toContain('UpdateDeviceRegistrationSystemCheck')
        // Key rotation requires isVerified — an unverified user is still mid-setup and should
        // never have its keys touched automatically.
        expect(names).not.toContain('KeyRotationSystemCheck')
      })

      describe('order and wiring', () => {
        // BCSC bundle, unverified, no registration yet; returns the updateRegistration spy the
        // service hands to UpdateDeviceRegistrationSystemCheck.
        const mockMainStackStore = ({
          bcscSecure = {},
          bcsc = {},
          bundleId = 'ca.bc.gov.id.servicescard',
        }: { bcscSecure?: Record<string, unknown>; bcsc?: Record<string, unknown>; bundleId?: string } = {}) => {
          const updateRegistration = jest.fn()
          jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue(bundleId)
          mockGetBundleId.mockReturnValue(bundleId)
          mockUseStore.mockReturnValue([
            {
              stateLoaded: true,
              developer: { environment: { analyticsAppId: 'test-app-id' } },
              bcsc: { analyticsOptIn: true, ...bcsc },
              bcscSecure: { isHydrated: true, hasCredentialRecord: false, ...bcscSecure },
            },
            jest.fn(),
          ])
          mockUseServices.mockReturnValue([{ info: jest.fn(), warn: jest.fn(), error: jest.fn() }])
          mockUseBCSCApiClientState.mockReturnValue({ client: {}, isClientReady: true })
          mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })
          jest.spyOn(React, 'useContext').mockReturnValue({ account: null })
          mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn() })
          mockUseRegistrationApi.mockReturnValue({})
          mockUseRegistrationService.mockReturnValue({ updateRegistration })
          mockUseEvidenceService.mockReturnValue({ getVerificationRequestStatus: jest.fn() })
          mockUseConfigApi.mockReturnValue({ getTermsOfUse: jest.fn() })
          return updateRegistration
        }

        const getCheckNames = async () => {
          const { result } = renderHook(() => useCreateSystemChecks())
          const checks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()
          return checks.map((check) => check.constructor.name)
        }

        // Initial onboarding: the registration token exists but no nickname has been chosen yet.
        it('runs only the verification request check, then Terms of Use, for a user waiting on a submitted request', async () => {
          mockMainStackStore({
            bcscSecure: {
              registrationAccessToken: 'test-registration-token',
              verificationRequestId: 'request-id',
              deviceCode: 'device-code',
              userCode: 'user-code',
            },
          })

          expect(await getCheckNames()).toEqual(['VerificationRequestStatusSystemCheck', 'TermsOfUseSystemCheck'])
        })

        it('runs only pending verification recovery, then Terms of Use, for a user with a device code and no submitted request', async () => {
          mockMainStackStore({
            bcscSecure: {
              registrationAccessToken: 'test-registration-token',
              deviceCode: 'device-code',
              userCode: 'user-code',
            },
          })

          expect(await getCheckNames()).toEqual(['PendingVerificationRecoverySystemCheck', 'TermsOfUseSystemCheck'])
        })

        it('runs only Terms of Use for a fresh user', async () => {
          mockMainStackStore()

          expect(await getCheckNames()).toEqual(['TermsOfUseSystemCheck'])
        })

        const verifiedUserChecksWithoutRegistrationUpdate = [
          'EventReasonAlertsSystemCheck',
          'RefreshTokenExpiredSystemCheck',
          'TermsOfUseSystemCheck',
        ]

        it('skips the registration update and key rotation on a non-BCSC bundle, even with a nickname and token', async () => {
          mockMainStackStore({
            bundleId: 'ca.bc.gov.BCWallet',
            bcscSecure: {
              hasCredentialRecord: true,
              refreshToken: UNEXPIRED_JWT,
              registrationAccessToken: 'test-registration-token',
            },
            bcsc: { selectedNickname: 'Test Device' },
          })

          expect(await getCheckNames()).toEqual(verifiedUserChecksWithoutRegistrationUpdate)
        })

        it('skips the registration update and key rotation without a registration token, even with a nickname', async () => {
          mockMainStackStore({
            bcscSecure: { hasCredentialRecord: true, refreshToken: UNEXPIRED_JWT },
            bcsc: { selectedNickname: 'Test Device' },
          })

          expect(await getCheckNames()).toEqual(verifiedUserChecksWithoutRegistrationUpdate)
        })

        // The account-change check needs a usable sign-in token, not a finished setup. Token-only devices are
        // unfinished here because the mocked store holds no credential record (verified is false).
        describe('the account-change check (EventReasonAlertsSystemCheck)', () => {
          it('runs for an unfinished device with a usable token, with no other verified-only check', async () => {
            mockMainStackStore({ bcscSecure: { refreshToken: UNEXPIRED_JWT, registrationAccessToken: 'reg-token' } })

            expect(await getCheckNames()).toEqual(['EventReasonAlertsSystemCheck', 'TermsOfUseSystemCheck'])
          })

          it('does not run for an unfinished device with no token', async () => {
            mockMainStackStore()

            expect(await getCheckNames()).not.toContain('EventReasonAlertsSystemCheck')
          })

          it.each([
            ['an unfinished device', { hasCredentialRecord: false }],
            ['a finished account', { hasCredentialRecord: true }],
          ])('does not run for %s whose token has expired', async (_name, secure) => {
            mockMainStackStore({ bcscSecure: { ...secure, refreshToken: EXPIRED_JWT } })

            expect(await getCheckNames()).not.toContain('EventReasonAlertsSystemCheck')
          })
        })

        it('passes the nickname to the registration service, suppressing transient alerts', async () => {
          const updateRegistration = mockMainStackStore({
            bcscSecure: { hasCredentialRecord: true, registrationAccessToken: 'test-registration-token' },
            bcsc: { selectedNickname: 'Test Device' },
          })

          const { result } = renderHook(() => useCreateSystemChecks())
          const checks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()
          const check = checks.find((c) => c.constructor.name === 'UpdateDeviceRegistrationSystemCheck') as unknown as {
            updateRegistration: () => Promise<unknown>
          }
          await check.updateRegistration()

          // No token is passed: the service reads the client ID and its token together, from storage
          expect(updateRegistration).toHaveBeenCalledWith('Test Device', {
            suppressTransientAlerts: true,
          })
        })
      })
    })

    describe('KeyRotationSystemCheck', () => {
      // Builds a verified, registered BCSC-build store; returns the dispatch spy so tests can
      // assert on it. Pass the same `dispatch` back in to rebuild the store across a rerender.
      const mockStoreWith = ({
        bcscSecure = {},
        bcsc = {},
        bundleId = 'ca.bc.gov.id.servicescard',
        dispatch = jest.fn(),
      }: {
        bcscSecure?: Record<string, unknown>
        bcsc?: Record<string, unknown>
        bundleId?: string
        dispatch?: jest.Mock
      } = {}) => {
        jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue(bundleId)
        mockGetBundleId.mockReturnValue(bundleId)
        mockUseStore.mockReturnValue([
          {
            stateLoaded: true,
            developer: { environment: { analyticsAppId: 'test-app-id' } },
            bcsc: {
              analyticsOptIn: true,
              selectedNickname: 'Test Device',
              ...bcsc,
            },
            bcscSecure: {
              isHydrated: true,
              hasCredentialRecord: true,
              registrationAccessToken: 'test-registration-token',
              ...bcscSecure,
            },
          },
          dispatch,
        ])
        mockUseServices.mockReturnValue([{ info: jest.fn(), warn: jest.fn(), error: jest.fn() }])
        mockUseBCSCApiClientState.mockReturnValue({ client: {}, isClientReady: true })
        mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })
        jest.spyOn(React, 'useContext').mockReturnValue({ account: { account_expiration_date: new Date() } })
        mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn() })
        mockUseRegistrationApi.mockReturnValue({})
        mockUseConfigApi.mockReturnValue({ getTermsOfUse: jest.fn() })
        return dispatch
      }

      it('is included for a verified, registered BCSC-build user', async () => {
        mockStoreWith()

        const { result } = renderHook(() => useCreateSystemChecks())
        const names = (await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()).map(
          (check) => check.constructor.name
        )

        expect(names).toContain('KeyRotationSystemCheck')
      })

      it('is not included without a registrationAccessToken', async () => {
        mockStoreWith({ bcscSecure: { registrationAccessToken: undefined } })

        const { result } = renderHook(() => useCreateSystemChecks())
        const names = (await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()).map(
          (check) => check.constructor.name
        )

        expect(names).not.toContain('KeyRotationSystemCheck')
      })

      it('is not included for a non-BCSC bundle', async () => {
        mockStoreWith({ bundleId: 'ca.bc.gov.BCWallet' })

        const { result } = renderHook(() => useCreateSystemChecks())
        const names = (await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()).map(
          (check) => check.constructor.name
        )

        expect(names).not.toContain('KeyRotationSystemCheck')
      })

      const findKeyRotationCheck = async () => {
        const { result } = renderHook(() => useCreateSystemChecks())
        const systemChecks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()
        return systemChecks.find((check) => check.constructor.name === 'KeyRotationSystemCheck') as any
      }

      describe('deferForPendingRegistrationUpdate (registered during this launch)', () => {
        const getChecks = async () => {
          const { result } = renderHook(() => useCreateSystemChecks())
          const checks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()
          return {
            registration: checks.find((c) => c.constructor.name === 'UpdateDeviceRegistrationSystemCheck') as any,
            rotation: checks.find((c) => c.constructor.name === 'KeyRotationSystemCheck') as any,
          }
        }

        // Runs the real check with what the hook handed it, so a wrong callback in the registerCurrentBuild slot fails
        const runRealRegistrationCheck = async (registration: { args: unknown[] }) => {
          const { UpdateDeviceRegistrationSystemCheck: RealCheck } = jest.requireActual(
            '@/services/system-checks/UpdateDeviceRegistrationSystemCheck'
          )
          await new RealCheck(...registration.args).onFail()
        }

        it('records the current build after a successful registration update', async () => {
          const dispatch = mockStoreWith()
          mockUseRegistrationService.mockReturnValue({ updateRegistration: jest.fn().mockResolvedValue({}) })

          const { registration } = await getChecks()
          await runRealRegistrationCheck(registration)

          expect(dispatch).toHaveBeenCalledWith({ type: 'bcsc/setRegisteredBuild' })
        })

        it('leaves the registered build unchanged after a failed registration update', async () => {
          const dispatch = mockStoreWith()
          mockUseRegistrationService.mockReturnValue({
            updateRegistration: jest.fn().mockRejectedValue(new Error('PUT failed')),
          })

          const { registration } = await getChecks()
          await runRealRegistrationCheck(registration)

          expect(dispatch).not.toHaveBeenCalledWith({ type: 'bcsc/setRegisteredBuild' })
        })

        it('does not defer when the registration update has not run this launch', async () => {
          mockStoreWith()
          mockUseRegistrationService.mockReturnValue({ updateRegistration: jest.fn() })

          const { rotation } = await getChecks()

          expect(rotation.deferForPendingRegistrationUpdate()).toBe(false)
        })

        it('defers once the registration update has succeeded this launch', async () => {
          mockStoreWith()
          mockUseRegistrationService.mockReturnValue({ updateRegistration: jest.fn().mockResolvedValue({}) })

          const { registration, rotation } = await getChecks()
          await registration.updateRegistration()

          expect(rotation.deferForPendingRegistrationUpdate()).toBe(true)
        })

        // A persistently failing PUT must never turn rotation off
        it('does not defer when the registration update failed this launch', async () => {
          mockStoreWith()
          mockUseRegistrationService.mockReturnValue({
            updateRegistration: jest.fn().mockRejectedValue(new Error('PUT failed')),
          })

          const { registration, rotation } = await getChecks()
          await expect(registration.updateRegistration()).rejects.toThrow('PUT failed')

          expect(rotation.deferForPendingRegistrationUpdate()).toBe(false)
        })

        // No selectedNickname means UpdateDeviceRegistrationSystemCheck is never constructed, so nothing
        // can ever set the ref and rotation must not be deferred.
        it('does not defer for a verified user with no selectedNickname', async () => {
          mockStoreWith({ bcsc: { selectedNickname: undefined } })

          const { registration, rotation } = await getChecks()

          expect(registration).toBeUndefined()
          expect(rotation.deferForPendingRegistrationUpdate()).toBe(false)
        })

        // The answer is read when the check runs, so a registration that finishes after the checks were
        // built still defers rotation.
        it('reads the registration outcome when the check runs, not when it is built', async () => {
          mockStoreWith()
          mockUseRegistrationService.mockReturnValue({ updateRegistration: jest.fn().mockResolvedValue({}) })

          const { registration, rotation } = await getChecks()
          expect(rotation.deferForPendingRegistrationUpdate()).toBe(false)

          await registration.updateRegistration()

          expect(rotation.deferForPendingRegistrationUpdate()).toBe(true)
        })
      })

      it('passes store.bcsc.lastKeyRotationAttemptAt through to the constructor unchanged', async () => {
        mockStoreWith({ bcsc: { lastKeyRotationAttemptAt: '2026-01-01T00:00:00.000Z' } })

        const check = await findKeyRotationCheck()

        expect(check.lastRotationAttemptAt).toBe('2026-01-01T00:00:00.000Z')
      })

      // Runs the real check with what the hook handed it, so a wrong callback in the recordKeyRotationAttempt slot fails
      it('records the attempt, once and before rotating, when the check rotates the key', async () => {
        const dispatch = mockStoreWith()
        jest.mocked(getToken).mockResolvedValue(null)
        jest.mocked(getAccount).mockResolvedValue({
          clientID: 'client-abc',
          issuer: 'https://idsit.gov.bc.ca/device/',
        } as any)
        mockRotateSigningKey.mockResolvedValue({ status: 'rotated', confirmed: true })
        const { KeyRotationSystemCheck: RealCheck } = jest.requireActual(
          '@/services/system-checks/KeyRotationSystemCheck'
        )

        const { args } = await findKeyRotationCheck()
        await new RealCheck(...args).onFail()

        expect(dispatch.mock.calls).toEqual([
          [{ type: 'bcsc/keyRotationAttempted', payload: [expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/)] }],
        ])
        expect(mockRotateSigningKey).toHaveBeenCalledTimes(1)
        expect(dispatch.mock.invocationCallOrder[0]).toBeLessThan(mockRotateSigningKey.mock.invocationCallOrder[0])
      })

      // Nothing in these tests exercises the KeyRotationSystemCheck class itself (it's mocked
      // above to just record its constructor args) — this drives the captured `rotate` closure
      // directly, the way the real class's onFail would.
      describe('rotate (the closure passed to KeyRotationSystemCheck)', () => {
        const issuer = 'https://idsit.gov.bc.ca/device/'
        const storedAccount = { clientID: 'client-abc', issuer } as any

        beforeEach(() => {
          mockRotateSigningKey.mockResolvedValue({ status: 'rotated', confirmed: true })
        })

        it('prefers a freshly-read native registration token over the render-time store value', async () => {
          mockStoreWith({ bcscSecure: { registrationAccessToken: 'store-registration-token' } })
          jest.mocked(getToken).mockResolvedValue({
            id: 'tok-1',
            type: TokenType.Registration,
            token: 'native-registration-token',
            created: 0,
          })
          jest.mocked(getAccount).mockResolvedValue(storedAccount)

          const check = await findKeyRotationCheck()
          await check.rotate()

          expect(getToken).toHaveBeenCalledWith(TokenType.Registration)
          expect(mockRotateSigningKey).toHaveBeenCalledWith(
            expect.anything(),
            { clientId: 'client-abc', issuer, registrationAccessToken: 'native-registration-token' },
            expect.anything()
          )
        })

        it('falls back to the store registration token when the native read comes back empty', async () => {
          mockStoreWith({ bcscSecure: { registrationAccessToken: 'store-registration-token' } })
          jest.mocked(getToken).mockResolvedValue(null)
          jest.mocked(getAccount).mockResolvedValue(storedAccount)

          const check = await findKeyRotationCheck()
          await check.rotate()

          expect(mockRotateSigningKey).toHaveBeenCalledWith(
            expect.anything(),
            { clientId: 'client-abc', issuer, registrationAccessToken: 'store-registration-token' },
            expect.anything()
          )
        })

        // Both native reads reject (not resolve null) on a missing account or an unavailable
        // keychain; the closure must degrade to the store fallback instead of throwing.
        it('falls back to the store registration token when the native token read rejects', async () => {
          mockStoreWith({ bcscSecure: { registrationAccessToken: 'store-registration-token' } })
          jest.mocked(getToken).mockRejectedValue(new Error('E_ACCOUNT_NOT_FOUND'))
          jest.mocked(getAccount).mockResolvedValue(storedAccount)

          const check = await findKeyRotationCheck()
          await check.rotate()

          expect(mockRotateSigningKey).toHaveBeenCalledWith(
            expect.anything(),
            { clientId: 'client-abc', issuer, registrationAccessToken: 'store-registration-token' },
            expect.anything()
          )
        })

        it('returns a failed, unconfirmed result instead of throwing when the native account read rejects', async () => {
          mockStoreWith({ bcscSecure: { registrationAccessToken: 'store-registration-token' } })
          jest.mocked(getToken).mockResolvedValue(null)
          jest.mocked(getAccount).mockRejectedValue(new Error('E_ACCOUNT_NOT_FOUND'))

          const check = await findKeyRotationCheck()
          const result = await check.rotate()

          expect(result).toEqual({ status: 'failed', confirmed: false })
          expect(mockRotateSigningKey).not.toHaveBeenCalled()
        })

        it('skips rotateSigningKey and returns a failed, unconfirmed result when the client ID is missing', async () => {
          mockStoreWith({ bcscSecure: { registrationAccessToken: 'store-registration-token' } })
          jest.mocked(getToken).mockResolvedValue(null)
          jest.mocked(getAccount).mockResolvedValue(null)

          const check = await findKeyRotationCheck()
          const result = await check.rotate()

          expect(result).toEqual({ status: 'failed', confirmed: false })
          expect(mockRotateSigningKey).not.toHaveBeenCalled()
        })

        it('does the same for an account that has no registration, whatever token app state holds', async () => {
          mockStoreWith({ bcscSecure: { registrationAccessToken: 'store-registration-token' } })
          jest.mocked(getToken).mockResolvedValue(null)
          jest.mocked(getAccount).mockResolvedValue({ issuer } as any)

          const check = await findKeyRotationCheck()
          const result = await check.rotate()

          expect(result).toEqual({ status: 'failed', confirmed: false })
          expect(mockRotateSigningKey).not.toHaveBeenCalled()
        })

        it('syncs the rotated registration token into the store when rotateSigningKey returns one', async () => {
          mockStoreWith({ bcscSecure: { registrationAccessToken: 'store-registration-token' } })
          jest.mocked(getToken).mockResolvedValue({
            id: 'tok-1',
            type: TokenType.Registration,
            token: 'native-registration-token',
            created: 0,
          })
          jest.mocked(getAccount).mockResolvedValue(storedAccount)
          mockRotateSigningKey.mockResolvedValue({
            status: 'rotated',
            confirmed: true,
            newRegistrationAccessToken: 'rotated-registration-token',
          })

          const check = await findKeyRotationCheck()
          await check.rotate()

          // Saved with the client ID and issuer it belongs to, never as a token on its own
          expect(mockSaveRegistration).toHaveBeenCalledWith({
            clientId: 'client-abc',
            issuer,
            registrationAccessToken: 'rotated-registration-token',
          })
        })

        it('does not touch the store when rotateSigningKey returns no rotated token', async () => {
          mockStoreWith({ bcscSecure: { registrationAccessToken: 'store-registration-token' } })
          jest.mocked(getToken).mockResolvedValue({
            id: 'tok-1',
            type: TokenType.Registration,
            token: 'native-registration-token',
            created: 0,
          })
          jest.mocked(getAccount).mockResolvedValue(storedAccount)
          mockRotateSigningKey.mockResolvedValue({ status: 'rotated', confirmed: true })

          const check = await findKeyRotationCheck()
          await check.rotate()

          expect(mockSaveRegistration).not.toHaveBeenCalled()
        })
      })
    })

    describe('VerificationRequestStatusSystemCheck', () => {
      const mockStoreWith = (bcscSecureOverrides: Record<string, unknown>, dispatch = jest.fn()) => {
        jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.bad')
        mockUseStore.mockReturnValue([
          {
            stateLoaded: true,
            developer: { environment: { analyticsAppId: 'test-app-id' } },
            bcsc: { analyticsOptIn: true },
            bcscSecure: { isHydrated: true, hasCredentialRecord: false, ...bcscSecureOverrides },
          },
          dispatch,
        ])
        mockUseServices.mockReturnValue([{ info: jest.fn(), error: jest.fn() }])
        mockUseBCSCApiClientState.mockReturnValue({ client: {}, isClientReady: true })
        mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })
        mockGetBundleId.mockReturnValue('ca.bc.gov.BCWallet')
        jest.spyOn(React, 'useContext').mockReturnValue({ account: null })
        mockUseConfigApi.mockReturnValue({ getTermsOfUse: jest.fn() })
        mockUseRegistrationApi.mockReturnValue({})
      }

      it('is not added when there is no verificationRequestId', async () => {
        mockStoreWith({ verificationRequestId: undefined })
        mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn() })
        mockUseEvidenceService.mockReturnValue({ getVerificationRequestStatus: jest.fn() })

        const { result } = renderHook(() => useCreateSystemChecks())
        const systemChecks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()

        expect(systemChecks.map((c) => c.constructor.name)).not.toContain('VerificationRequestStatusSystemCheck')
      })

      it('is not added once the user is verified, even with a verificationRequestId', async () => {
        mockStoreWith({ hasCredentialRecord: true, verificationRequestId: 'req-1' })
        mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn() })
        mockUseEvidenceService.mockReturnValue({ getVerificationRequestStatus: jest.fn() })

        const { result } = renderHook(() => useCreateSystemChecks())
        const systemChecks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()

        expect(systemChecks.map((c) => c.constructor.name)).not.toContain('VerificationRequestStatusSystemCheck')
      })

      it('is added when unverified with a pending verificationRequestId', async () => {
        mockStoreWith({ verificationRequestId: 'req-1', deviceCode: 'device-1', userCode: 'user-1' })
        mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn(), checkDeviceCodeStatus: jest.fn() })
        mockUseEvidenceService.mockReturnValue({ getVerificationRequestStatus: jest.fn() })

        const { result } = renderHook(() => useCreateSystemChecks())
        const systemChecks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()

        expect(systemChecks.map((c) => c.constructor.name)).toContain('VerificationRequestStatusSystemCheck')
      })

      it('wires its status getter to evidenceApi.getVerificationRequestStatus for the pending request', async () => {
        mockStoreWith({ verificationRequestId: 'req-1', deviceCode: 'device-1', userCode: 'user-1' })
        mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn(), checkDeviceCodeStatus: jest.fn() })
        const getVerificationRequestStatus = jest.fn().mockResolvedValue({ status: 'pending' })
        mockUseEvidenceService.mockReturnValue({ getVerificationRequestStatus })

        const { result } = renderHook(() => useCreateSystemChecks())
        const systemChecks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()
        const check = systemChecks.find((c) => c.constructor.name === 'VerificationRequestStatusSystemCheck') as any

        await check.getVerificationRequestStatus()

        expect(getVerificationRequestStatus).toHaveBeenCalledWith('req-1')
      })

      it('rejects the token exchange when deviceCode or userCode is missing', async () => {
        mockStoreWith({ verificationRequestId: 'req-1', deviceCode: undefined, userCode: undefined })
        const checkDeviceCodeStatus = jest.fn()
        mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn(), checkDeviceCodeStatus })
        mockUseEvidenceService.mockReturnValue({ getVerificationRequestStatus: jest.fn() })

        const { result } = renderHook(() => useCreateSystemChecks())
        const systemChecks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()
        const check = systemChecks.find((c) => c.constructor.name === 'VerificationRequestStatusSystemCheck') as any

        await expect(check.checkDeviceCodeStatus()).rejects.toThrow(
          'Missing deviceCode or userCode for verification token exchange'
        )
        expect(checkDeviceCodeStatus).not.toHaveBeenCalled()
      })

      it('exchanges the device code via tokenApi.checkDeviceCodeStatus when both codes are present', async () => {
        mockStoreWith({ verificationRequestId: 'req-1', deviceCode: 'device-1', userCode: 'user-1' })
        const checkDeviceCodeStatus = jest.fn().mockResolvedValue(undefined)
        mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn(), checkDeviceCodeStatus })
        mockUseEvidenceService.mockReturnValue({ getVerificationRequestStatus: jest.fn() })

        const { result } = renderHook(() => useCreateSystemChecks())
        const systemChecks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()
        const check = systemChecks.find((c) => c.constructor.name === 'VerificationRequestStatusSystemCheck') as any

        await check.checkDeviceCodeStatus()

        expect(checkDeviceCodeStatus).toHaveBeenCalledWith('device-1', 'user-1')
      })

      it('wires its recorder to the store, so the status it records lands as a status-received action', async () => {
        const dispatch = jest.fn()
        mockStoreWith({ verificationRequestId: 'req-1', deviceCode: 'device-1', userCode: 'user-1' }, dispatch)
        mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn(), checkDeviceCodeStatus: jest.fn() })
        mockUseEvidenceService.mockReturnValue({ getVerificationRequestStatus: jest.fn() })

        const { result } = renderHook(() => useCreateSystemChecks())
        const systemChecks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()
        const check = systemChecks.find((c) => c.constructor.name === 'VerificationRequestStatusSystemCheck') as any

        check.recordVerificationRequestStatus('cancelled', 'Video too dark')

        expect(dispatch).toHaveBeenCalledWith({
          type: 'bcsc/verificationStatusReceived',
          payload: [{ status: 'cancelled', status_message: 'Video too dark' }],
        })
      })

      it('skips the token exchange when a refreshToken already exists (device code already redeemed)', async () => {
        mockStoreWith({
          verificationRequestId: 'req-1',
          deviceCode: 'device-1',
          userCode: 'user-1',
          refreshToken: 'existing-refresh-token',
        })
        const checkDeviceCodeStatus = jest.fn()
        mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn(), checkDeviceCodeStatus })
        mockUseEvidenceService.mockReturnValue({ getVerificationRequestStatus: jest.fn() })

        const { result } = renderHook(() => useCreateSystemChecks())
        const systemChecks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()
        const check = systemChecks.find((c) => c.constructor.name === 'VerificationRequestStatusSystemCheck') as any

        await expect(check.checkDeviceCodeStatus()).resolves.toBeUndefined()
        expect(checkDeviceCodeStatus).not.toHaveBeenCalled()
      })
    })

    describe('PendingVerificationRecoverySystemCheck', () => {
      const mockStoreWith = (bcscSecureOverrides: Record<string, unknown>, dispatch = jest.fn()) => {
        jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.bad')
        mockUseStore.mockReturnValue([
          {
            stateLoaded: true,
            developer: { environment: { analyticsAppId: 'test-app-id' } },
            bcsc: { analyticsOptIn: true },
            bcscSecure: { isHydrated: true, hasCredentialRecord: false, ...bcscSecureOverrides },
          },
          dispatch,
        ])
        mockUseServices.mockReturnValue([{ info: jest.fn(), error: jest.fn() }])
        mockUseBCSCApiClientState.mockReturnValue({ client: {}, isClientReady: true })
        mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })
        mockGetBundleId.mockReturnValue('ca.bc.gov.BCWallet')
        jest.spyOn(React, 'useContext').mockReturnValue({ account: null })
        mockUseConfigApi.mockReturnValue({ getTermsOfUse: jest.fn() })
        mockUseRegistrationApi.mockReturnValue({})
        mockUseEvidenceService.mockReturnValue({ getVerificationRequestStatus: jest.fn() })
      }

      it('is not added when there is no pending deviceCode/userCode', async () => {
        mockStoreWith({ deviceCode: undefined, userCode: undefined })
        mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn(), checkDeviceCodeStatus: jest.fn() })

        const { result } = renderHook(() => useCreateSystemChecks())
        const systemChecks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()

        expect(systemChecks.map((c) => c.constructor.name)).not.toContain('PendingVerificationRecoverySystemCheck')
      })

      it('is not added once the user is verified, even with deviceCode/userCode present', async () => {
        mockStoreWith({ hasCredentialRecord: true, deviceCode: 'device-1', userCode: 'user-1' })
        mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn(), checkDeviceCodeStatus: jest.fn() })

        const { result } = renderHook(() => useCreateSystemChecks())
        const systemChecks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()

        expect(systemChecks.map((c) => c.constructor.name)).not.toContain('PendingVerificationRecoverySystemCheck')
      })

      it('is not added when a verificationRequestId is present — the backcheck check handles that case', async () => {
        mockStoreWith({ verificationRequestId: 'req-1', deviceCode: 'device-1', userCode: 'user-1' })
        mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn(), checkDeviceCodeStatus: jest.fn() })

        const { result } = renderHook(() => useCreateSystemChecks())
        const systemChecks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()
        const names = systemChecks.map((c) => c.constructor.name)

        expect(names).toContain('VerificationRequestStatusSystemCheck')
        expect(names).not.toContain('PendingVerificationRecoverySystemCheck')
      })

      it('is added when unverified with a pending deviceCode/userCode and no verificationRequestId', async () => {
        mockStoreWith({ deviceCode: 'device-1', userCode: 'user-1' })
        mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn(), checkDeviceCodeStatus: jest.fn() })

        const { result } = renderHook(() => useCreateSystemChecks())
        const systemChecks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()

        expect(systemChecks.map((c) => c.constructor.name)).toContain('PendingVerificationRecoverySystemCheck')
      })

      it('wires its recorder to the store, so the status it records lands as a status-received action', async () => {
        const dispatch = jest.fn()
        mockStoreWith({ deviceCode: 'device-2', userCode: 'user-2' }, dispatch)
        mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn(), checkDeviceCodeStatus: jest.fn() })

        const { result } = renderHook(() => useCreateSystemChecks())
        const systemChecks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()
        const check = systemChecks.find((c) => c.constructor.name === 'PendingVerificationRecoverySystemCheck') as any

        check.recordVerificationRequestStatus('verified')

        expect(dispatch).toHaveBeenCalledWith({
          type: 'bcsc/verificationStatusReceived',
          payload: [{ status: 'verified' }],
        })
      })

      it('wires checkVerificationStatus to the token service using the pending device/user code', async () => {
        mockStoreWith({ deviceCode: 'device-2', userCode: 'user-2' })
        const checkDeviceCodeStatus = jest.fn().mockResolvedValue(undefined)
        mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn(), checkDeviceCodeStatus })

        const { result } = renderHook(() => useCreateSystemChecks())
        const systemChecks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()
        const check = systemChecks.find((c) => c.constructor.name === 'PendingVerificationRecoverySystemCheck') as any

        await check.checkVerificationStatus()

        expect(checkDeviceCodeStatus).toHaveBeenCalledWith('device-2', 'user-2')
      })

      it('reports success without a network call when a refreshToken already exists (device code already redeemed)', async () => {
        mockStoreWith({ deviceCode: 'device-2', userCode: 'user-2', refreshToken: 'existing-refresh-token' })
        const checkDeviceCodeStatus = jest.fn()
        mockUseTokenApi.mockReturnValue({ getCachedIdTokenMetadata: jest.fn(), checkDeviceCodeStatus })

        const { result } = renderHook(() => useCreateSystemChecks())
        const systemChecks = await result.current[SystemCheckScope.MAIN_STACK].getSystemChecks()
        const check = systemChecks.find((c) => c.constructor.name === 'PendingVerificationRecoverySystemCheck') as any

        await expect(check.checkVerificationStatus()).resolves.toBe(true)
        expect(checkDeviceCodeStatus).not.toHaveBeenCalled()
      })
    })
  })

  describe('VERIFY scope', () => {
    const mockHydratedStore = (bcscSecureOverrides: Record<string, unknown> = {}) => {
      mockUseStore.mockReturnValue([
        {
          stateLoaded: true,
          developer: { environment: { analyticsAppId: 'test-app-id' } },
          bcsc: { analyticsOptIn: true },
          bcscSecure: { isHydrated: true, ...bcscSecureOverrides },
        },
        jest.fn(),
      ])
      mockUseServices.mockReturnValue([{ info: jest.fn(), error: jest.fn() }])
      mockUseBCSCApiClientState.mockReturnValue({ client: {}, isClientReady: true })
      mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })
      jest.spyOn(React, 'useContext').mockReturnValue({ account: {} })
    }

    it('should be ready when secure state is hydrated', () => {
      jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
      mockHydratedStore()

      const { result } = renderHook(() => useCreateSystemChecks())

      expect(result.current[SystemCheckScope.VERIFY].isReady).toBe(true)
    })

    it('should return the VerificationSessionExpiredSystemCheck', async () => {
      jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
      mockHydratedStore()

      const { result } = renderHook(() => useCreateSystemChecks())

      const systemChecks = await result.current[SystemCheckScope.VERIFY].getSystemChecks()

      expect(systemChecks).toHaveLength(1)
      expect(systemChecks[0].constructor.name).toBe('VerificationSessionExpiredSystemCheck')
    })

    it('runs no checks once IAS has issued the device its tokens', async () => {
      jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
      mockHydratedStore({ refreshToken: 'refresh-token', deviceCode: 'device-1', userCode: 'user-1' })

      const { result } = renderHook(() => useCreateSystemChecks())

      const systemChecks = await result.current[SystemCheckScope.VERIFY].getSystemChecks()

      expect(systemChecks).toHaveLength(0)
    })

    it('still checks a device whose tokens belong to an inactive card', async () => {
      jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
      mockHydratedStore({ refreshToken: 'refresh-token', credentialDeactivated: true })

      const { result } = renderHook(() => useCreateSystemChecks())

      const systemChecks = await result.current[SystemCheckScope.VERIFY].getSystemChecks()

      expect(systemChecks.map((check) => check.constructor.name)).toEqual(['VerificationSessionExpiredSystemCheck'])
    })

    it('asks IAS through the evidence API status of the send-video request, not the evidence service', async () => {
      jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
      mockHydratedStore({ verificationRequestId: 'req-1', deviceCode: 'device-1', userCode: 'user-1' })
      const getVerificationRequestStatus = jest.fn().mockResolvedValue({ status: 'pending' })
      const serviceGetVerificationRequestStatus = jest.fn()
      mockUseEvidenceApi.mockReturnValue({ getVerificationRequestStatus })
      mockUseEvidenceService.mockReturnValue({ getVerificationRequestStatus: serviceGetVerificationRequestStatus })

      const { result } = renderHook(() => useCreateSystemChecks())

      const [check] = (await result.current[SystemCheckScope.VERIFY].getSystemChecks()) as any[]
      await check.requestWithDeviceCode()

      expect(getVerificationRequestStatus).toHaveBeenCalledWith('req-1')
      expect(serviceGetVerificationRequestStatus).not.toHaveBeenCalled()
    })

    it('has no request to ask IAS with before a send-video request exists', async () => {
      jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
      mockHydratedStore({ deviceCode: 'device-1', userCode: 'user-1' })

      const { result } = renderHook(() => useCreateSystemChecks())

      const [check] = (await result.current[SystemCheckScope.VERIFY].getSystemChecks()) as any[]

      expect(check.requestWithDeviceCode).toBeUndefined()
    })
  })

  describe('the onboarding answers it hands to the checks', () => {
    // An unverified user, so no check needs a session; returns the dispatch spy
    const mockStoreWithAnswers = (bcsc: Record<string, unknown> = {}) => {
      const dispatch = jest.fn()
      mockUseStore.mockReturnValue([
        { stateLoaded: true, developer: { environment: {} }, bcsc, bcscSecure: { isHydrated: true } },
        dispatch,
      ])
      mockUseServices.mockReturnValue([{ info: jest.fn(), error: jest.fn() }])
      mockUseBCSCApiClientState.mockReturnValue({ client: {}, isClientReady: true })
      mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })
      jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
      jest.spyOn(React, 'useContext').mockReturnValue({ account: null })
      return dispatch
    }

    // Builds the real check from what the hook handed it, so a wrong value or callback in any slot fails
    const realChecks = {
      ...jest.requireActual('@/services/system-checks/AnalyticsSystemCheck'),
      ...jest.requireActual('@/services/system-checks/TermsOfUseSystemCheck'),
    }
    const realCheck = async (scope: SystemCheckScope, name: string) => {
      const { result } = renderHook(() => useCreateSystemChecks())
      const checks = await result.current[scope].getSystemChecks()
      const { args } = checks.find((check) => check.constructor.name === name) as unknown as { args: unknown[] }
      return new realChecks[name](...args)
    }

    it('starts the tracker at launch only for a user who opted in', async () => {
      mockStoreWithAnswers({ analyticsOptIn: true })
      expect((await realCheck(SystemCheckScope.STARTUP, 'AnalyticsSystemCheck')).runCheck()).toBe(false)

      mockStoreWithAnswers({ analyticsOptIn: false })
      expect((await realCheck(SystemCheckScope.STARTUP, 'AnalyticsSystemCheck')).runCheck()).toBe(true)
    })

    it('asks again when the accepted terms are out of date', async () => {
      mockStoreWithAnswers({ acceptedTermsOfUseVersion: '7' })
      mockUseConfigApi.mockReturnValue({ getTermsOfUse: jest.fn().mockResolvedValue({ version: '8' }) })

      expect(await (await realCheck(SystemCheckScope.MAIN_STACK, 'TermsOfUseSystemCheck')).runCheck()).toBe(false)
    })

    it('records the current terms for a user with no accepted version', async () => {
      const dispatch = mockStoreWithAnswers()
      mockUseConfigApi.mockReturnValue({ getTermsOfUse: jest.fn().mockResolvedValue({ version: '8' }) })

      const check = await realCheck(SystemCheckScope.MAIN_STACK, 'TermsOfUseSystemCheck')
      expect(await check.runCheck()).toBe(true)
      check.onSuccess()

      expect(dispatch).toHaveBeenCalledWith({ type: 'bcsc/updateAcceptedTermsOfUseVersion', payload: ['8'] })
    })
  })
})
