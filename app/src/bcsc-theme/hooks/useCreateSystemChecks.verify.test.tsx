import { BCSCModals } from '@/bcsc-theme/types/navigators'
import { AppError } from '@/errors/appError'
import { ErrorRegistry } from '@/errors/errorRegistry'
import { runSystemChecks } from '@/services/system-checks/system-checks'
import { renderHook } from '@testing-library/react-native'
import { AxiosError } from 'axios'
import React from 'react'
import * as DeviceInfo from 'react-native-device-info'
import { useCreateSystemChecks } from './useCreateSystemChecks'
import { SystemCheckScope } from './useSystemChecks'

// Runs the VERIFY scope through the real VerificationSessionExpiredSystemCheck; useCreateSystemChecks.test.tsx
// replaces that class with a stub to test the scope's wiring.

jest.mock('@/bcsc-theme/api/hooks/useFactoryReset')

const mockUseStore = jest.fn()
const mockUseServices = jest.fn()
const mockUseBCSCApiClientState = jest.fn()
const mockUseTokenApi = jest.fn()
const mockUseConfigApi = jest.fn()
const mockUseEvidenceApi = jest.fn()
const mockUseRegistrationService = jest.fn()
const mockUseEvidenceService = jest.fn()
const mockUseNavigation = jest.fn()
const mockUseNavigationContainer = jest.fn()
const mockUseServerStatus = jest.fn()
const mockSaveRegistration = jest.fn()

jest.mock('@bifold/core', () => ({
  useStore: () => mockUseStore(),
  useServices: () => mockUseServices(),
  TOKENS: { UTIL_LOGGER: 'UTIL_LOGGER' },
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
jest.mock('@/bcsc-theme/api/hooks/useTokenApi', () => () => mockUseTokenApi())
jest.mock('../api/hooks/useConfigApi', () => () => mockUseConfigApi())
jest.mock('../api/hooks/useEvidenceApi', () => () => mockUseEvidenceApi())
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
jest.mock('@/bcsc-theme/contexts/ServerStatusContext', () => ({
  useServerStatus: () => mockUseServerStatus(),
}))
jest.mock('@/bcsc-theme/components/AppBanner', () => ({
  BCSCBanner: { IAS_SERVER_UNAVAILABLE: 'IASServerUnavailableBanner' },
}))
jest.mock('@/store', () => ({ BCDispatchAction: { SET_INSTALL_ID: 'bcsc/setInstallId' } }))

const DAY_SECONDS = 24 * 60 * 60

/** An evidence API failure as the API client throws it: an AppError around the axios error. */
const iasError = (definition: Parameters<typeof AppError.fromErrorDefinition>[0], status?: number) =>
  AppError.fromErrorDefinition(definition, {
    cause: new AxiosError(
      'Request failed',
      'ERR_BAD_REQUEST',
      undefined,
      undefined,
      status ? ({ status } as any) : undefined
    ),
    track: false,
  })

const storeWith = (bcscSecure: Record<string, unknown>) => [
  {
    stateLoaded: true,
    developer: { environment: { analyticsAppId: 'test-app-id' }, remoteDebugging: {} },
    bcsc: {},
    bcscSecure: {
      isHydrated: true,
      deviceCode: 'device-code',
      userCode: 'user-code',
      deviceCodeExpiresAt: new Date(Date.now() - DAY_SECONDS * 1000),
      ...bcscSecure,
    },
  },
  jest.fn(),
]

// Changes the store while the scope runs, as a screen beside the check would
let updateSecureState: (bcscSecure: Record<string, unknown>) => void = () => undefined

/**
 * Runs the VERIFY scope over `bcscSecure` with the device code's stored deadline a day in the past, and
 * returns the navigation mock.
 */
const runVerifyScope = async (bcscSecure: Record<string, unknown>) => {
  jest.spyOn(DeviceInfo, 'getBundleId').mockReturnValue('ca.bc.gov.id.servicescard')
  jest.spyOn(React, 'useContext').mockReturnValue({ account: {} })
  const navigate = jest.fn()
  mockUseNavigation.mockReturnValue({ navigate })
  mockUseStore.mockReturnValue(storeWith(bcscSecure))
  mockUseServices.mockReturnValue([{ info: jest.fn(), warn: jest.fn(), error: jest.fn() }])
  mockUseBCSCApiClientState.mockReturnValue({ client: {}, isClientReady: true })
  mockUseNavigationContainer.mockReturnValue({ isNavigationReady: true })
  mockUseServerStatus.mockReturnValue({ serverStatus: null, refresh: jest.fn() })

  const { result, rerender } = renderHook(() => useCreateSystemChecks())
  updateSecureState = (next) => {
    mockUseStore.mockReturnValue(storeWith(next))
    rerender({})
  }
  await runSystemChecks(await result.current[SystemCheckScope.VERIFY].getSystemChecks())

  return navigate
}

describe('VERIFY scope once the stored device code deadline has passed', () => {
  const getVerificationRequestStatus = jest.fn()

  beforeEach(() => {
    getVerificationRequestStatus.mockReset()
    mockUseEvidenceApi.mockReturnValue({ getVerificationRequestStatus })
  })

  it('resumes a device IAS has issued tokens to without the expired-session screen', async () => {
    const navigate = await runVerifyScope({ refreshToken: 'refresh-token' })

    expect(navigate).not.toHaveBeenCalledWith(BCSCModals.VerificationSessionExpired)
  })

  it('lets a user whose send-video request IAS approved finish setup', async () => {
    getVerificationRequestStatus.mockResolvedValue({ id: 'request-id', status: 'verified' })

    const navigate = await runVerifyScope({ verificationRequestId: 'request-id', userSubmittedVerificationVideo: true })

    expect(navigate).not.toHaveBeenCalledWith(BCSCModals.VerificationSessionExpired)
    expect(getVerificationRequestStatus).toHaveBeenCalledWith('request-id')
  })

  it('shows the expired-session screen when IAS refuses the device code', async () => {
    getVerificationRequestStatus.mockRejectedValue(iasError(ErrorRegistry.UNAUTHORIZED, 401))

    const navigate = await runVerifyScope({ verificationRequestId: 'request-id', userSubmittedVerificationVideo: true })

    expect(navigate).toHaveBeenCalledWith(BCSCModals.VerificationSessionExpired)
  })

  it('lets a user finish setup when IAS refuses a code exchanged for tokens while it was asked', async () => {
    const submitted = { verificationRequestId: 'request-id', userSubmittedVerificationVideo: true }
    // The pending-review screen exchanges the code and stores the tokens before this refusal lands
    getVerificationRequestStatus.mockImplementation(async () => {
      updateSecureState({ ...submitted, refreshToken: 'refresh-token' })
      throw iasError(ErrorRegistry.UNAUTHORIZED, 401)
    })

    const navigate = await runVerifyScope(submitted)

    expect(navigate).not.toHaveBeenCalledWith(BCSCModals.VerificationSessionExpired)
  })

  it('does not block the user when IAS cannot be reached', async () => {
    getVerificationRequestStatus.mockRejectedValue(iasError(ErrorRegistry.NO_INTERNET))

    const navigate = await runVerifyScope({ verificationRequestId: 'request-id', userSubmittedVerificationVideo: true })

    expect(navigate).not.toHaveBeenCalledWith(BCSCModals.VerificationSessionExpired)
  })

  it('does not block the user when IAS rejects the device clock', async () => {
    getVerificationRequestStatus.mockRejectedValue(iasError(ErrorRegistry.CLOCK_SKEW_ERROR, 401))

    const navigate = await runVerifyScope({ verificationRequestId: 'request-id', userSubmittedVerificationVideo: true })

    expect(navigate).not.toHaveBeenCalledWith(BCSCModals.VerificationSessionExpired)
  })

  it('shows the expired-session screen without asking IAS when no send-video request was made', async () => {
    const navigate = await runVerifyScope({})

    expect(navigate).toHaveBeenCalledWith(BCSCModals.VerificationSessionExpired)
    expect(getVerificationRequestStatus).not.toHaveBeenCalled()
  })
})

describe('VERIFY scope with no device code session to expire', () => {
  const getVerificationRequestStatus = jest.fn()

  beforeEach(() => {
    getVerificationRequestStatus.mockReset()
    mockUseEvidenceApi.mockReturnValue({ getVerificationRequestStatus })
  })

  it('does not show the expired-session screen when no device code is saved', async () => {
    const navigate = await runVerifyScope({ deviceCode: undefined })

    expect(navigate).not.toHaveBeenCalledWith(BCSCModals.VerificationSessionExpired)
  })

  it('does not show the expired-session screen when the device code has no deadline', async () => {
    const navigate = await runVerifyScope({ deviceCodeExpiresAt: undefined })

    expect(navigate).not.toHaveBeenCalledWith(BCSCModals.VerificationSessionExpired)
  })
})
