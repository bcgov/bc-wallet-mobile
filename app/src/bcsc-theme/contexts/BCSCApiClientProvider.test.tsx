import BCSCApiClient from '@/bcsc-theme/api/client'
import {
  _resetBCSCApiClientSingleton,
  BCSCApiClientContext,
  BCSCApiClientProvider,
} from '@/bcsc-theme/contexts/BCSCApiClientContext'
import { BCSCModals } from '@/bcsc-theme/types/navigators'
import { ErrorAlertProvider } from '@/contexts/ErrorAlertContext'
import { AppError } from '@/errors/appError'
import { ErrorRegistry } from '@/errors/errorRegistry'
import * as Bifold from '@bifold/core'
import { MockLogger } from '@bifold/core'
import { CommonActions, useNavigation } from '@react-navigation/native'
import { renderHook, waitFor } from '@testing-library/react-native'
import { AxiosError } from 'axios'
import { useContext } from 'react'
import * as FactoryReset from '../api/hooks/useFactoryReset'
import { BCSCStackProvider } from './BCSCStackContext'

jest.mock('@/bcsc-theme/api/client')

jest.mock('@/errors/components/AlertModal', () => ({
  BCSCAlertModal: () => null,
}))

jest.mock('@bifold/core')

jest.mock('../api/hooks/useFactoryReset')

describe('BCSCApiClientProvider', () => {
  beforeEach(() => {
    _resetBCSCApiClientSingleton()
    jest.resetAllMocks()
  })

  it('should initialize the client', async () => {
    const bifoldMock = jest.mocked(Bifold)
    const bcscApiClientMock = jest.mocked(BCSCApiClient)
    const factoryResetMock = jest.mocked(FactoryReset)

    const mockStore: any = {
      stateLoaded: true,
      developer: {
        environment: {
          iasApiBaseUrl: 'https://example.com',
        },
        remoteDebugging: {
          sessionId: undefined,
        },
      },
      bcscSecure: {
        refreshToken: 'mockRefreshToken',
        additionalEvidenceData: [],
      },
      bcsc: {},
    }

    const mockLogger = new MockLogger()
    const dispatchMock = jest.fn()

    factoryResetMock.useFactoryReset.mockReturnValue(jest.fn())
    bifoldMock.useServices.mockReturnValue([mockLogger])
    bifoldMock.useStore.mockReturnValue([mockStore, dispatchMock])

    bcscApiClientMock.prototype.fetchEndpointsAndConfig = jest.fn().mockResolvedValue(true)

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ErrorAlertProvider>
        <BCSCStackProvider>
          <BCSCApiClientProvider>{children}</BCSCApiClientProvider>
        </BCSCStackProvider>
      </ErrorAlertProvider>
    )

    const { result } = renderHook(() => useContext(BCSCApiClientContext), { wrapper })

    await waitFor(() => {
      expect(result.current?.client).toBeDefined()
      expect(result.current?.client).toBeInstanceOf(BCSCApiClient)
      expect(result.current?.isClientReady).toBe(true)
      expect(result.current?.error).toBeNull()
      expect(bcscApiClientMock.prototype.fetchEndpointsAndConfig).toHaveBeenCalledTimes(1)
    })
  })

  it('should warm up the JWK cache once, after fetchEndpointsAndConfig resolves', async () => {
    const bifoldMock = jest.mocked(Bifold)
    const bcscApiClientMock = jest.mocked(BCSCApiClient)
    const factoryResetMock = jest.mocked(FactoryReset)

    const mockStore: any = {
      stateLoaded: true,
      developer: {
        environment: {
          iasApiBaseUrl: 'https://example.com',
        },
        remoteDebugging: {
          sessionId: undefined,
        },
      },
      bcscSecure: {
        refreshToken: 'mockRefreshToken',
        additionalEvidenceData: [],
      },
      bcsc: {},
    }

    const mockLogger = new MockLogger()
    const dispatchMock = jest.fn()
    const callOrder: string[] = []

    factoryResetMock.useFactoryReset.mockReturnValue(jest.fn())
    bifoldMock.useServices.mockReturnValue([mockLogger])
    bifoldMock.useStore.mockReturnValue([mockStore, dispatchMock])

    bcscApiClientMock.prototype.fetchEndpointsAndConfig = jest.fn().mockImplementation(async () => {
      callOrder.push('fetchEndpointsAndConfig')
    })
    bcscApiClientMock.prototype.fetchJwk = jest.fn().mockImplementation(async () => {
      callOrder.push('fetchJwk')
      return null
    })

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ErrorAlertProvider>
        <BCSCStackProvider>
          <BCSCApiClientProvider>{children}</BCSCApiClientProvider>
        </BCSCStackProvider>
      </ErrorAlertProvider>
    )

    const { result } = renderHook(() => useContext(BCSCApiClientContext), { wrapper })

    await waitFor(() => {
      expect(result.current?.isClientReady).toBe(true)
      expect(bcscApiClientMock.prototype.fetchJwk).toHaveBeenCalledTimes(1)
    })

    expect(callOrder).toEqual(['fetchEndpointsAndConfig', 'fetchJwk'])
  })

  it('should not initialize if store.stateLoaded is false', async () => {
    const bifoldMock = jest.mocked(Bifold)
    const bcscApiClientMock = jest.mocked(BCSCApiClient)
    const factoryResetMock = jest.mocked(FactoryReset)

    const mockStore: any = {
      stateLoaded: false,
      developer: { environment: { iasApiBaseUrl: 'https://example.com' }, remoteDebugging: { sessionId: undefined } },
      bcscSecure: {
        refreshToken: 'mockRefreshToken',
        additionalEvidenceData: [],
      },
      bcsc: {},
    }

    const dispatchMock = jest.fn()
    factoryResetMock.useFactoryReset.mockReturnValue(jest.fn())
    bifoldMock.useServices.mockReturnValue([{}])
    bifoldMock.useStore.mockReturnValue([mockStore, dispatchMock])

    bcscApiClientMock.prototype.fetchEndpointsAndConfig = jest.fn().mockResolvedValue(true)

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ErrorAlertProvider>
        <BCSCStackProvider>
          <BCSCApiClientProvider>{children}</BCSCApiClientProvider>
        </BCSCStackProvider>
      </ErrorAlertProvider>
    )

    const { result } = renderHook(() => useContext(BCSCApiClientContext), { wrapper })

    // No initialization → stays false
    expect(result.current?.isClientReady).toBe(false)
    expect(result.current?.client).toBeNull()
    expect(result.current?.error).toBeNull()
    expect(bcscApiClientMock.prototype.fetchEndpointsAndConfig).not.toHaveBeenCalled()
  })

  it('should not initialize if iasApiBaseUrl is missing', async () => {
    const bifoldMock = jest.mocked(Bifold)
    const bcscApiClientMock = jest.mocked(BCSCApiClient)
    const factoryResetMock = jest.mocked(FactoryReset)

    const mockStore: any = {
      stateLoaded: true,
      developer: { environment: { iasApiBaseUrl: '' }, remoteDebugging: { sessionId: undefined } },
      bcscSecure: {
        refreshToken: 'mockRefreshToken',
        additionalEvidenceData: [],
      },
      bcsc: {},
    }
    const dispatchMock = jest.fn()
    factoryResetMock.useFactoryReset.mockReturnValue(jest.fn())
    bifoldMock.useServices.mockReturnValue([{}])
    bifoldMock.useStore.mockReturnValue([mockStore, dispatchMock])

    bcscApiClientMock.prototype.fetchEndpointsAndConfig = jest.fn().mockResolvedValue(true)

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ErrorAlertProvider>
        <BCSCStackProvider>
          <BCSCApiClientProvider>{children}</BCSCApiClientProvider>
        </BCSCStackProvider>
      </ErrorAlertProvider>
    )

    const { result } = renderHook(() => useContext(BCSCApiClientContext), { wrapper })

    expect(result.current?.isClientReady).toBe(false)
    expect(result.current?.client).toBeNull()
    expect(result.current?.error).toBeNull()
    expect(bcscApiClientMock.prototype.fetchEndpointsAndConfig).not.toHaveBeenCalled()
  })

  it('should use the singleton instance', async () => {
    const bifoldMock = jest.mocked(Bifold)
    const bcscApiClientMock = jest.mocked(BCSCApiClient)
    const factoryResetMock = jest.mocked(FactoryReset)

    const mockStore: any = {
      stateLoaded: true,
      developer: { environment: { iasApiBaseUrl: 'https://example.com' }, remoteDebugging: { sessionId: undefined } },
      bcscSecure: {
        refreshToken: 'mockRefreshToken',
        additionalEvidenceData: [],
      },
      bcsc: {},
    }

    const dispatchMock = jest.fn()
    const mockLogger = new MockLogger()
    factoryResetMock.useFactoryReset.mockReturnValue(jest.fn())
    bifoldMock.useServices.mockReturnValue([mockLogger])
    bifoldMock.useStore.mockReturnValue([mockStore, dispatchMock])

    bcscApiClientMock.prototype.fetchEndpointsAndConfig = jest.fn().mockResolvedValue(true)

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ErrorAlertProvider>
        <BCSCStackProvider>
          <BCSCApiClientProvider>{children}</BCSCApiClientProvider>
        </BCSCStackProvider>
      </ErrorAlertProvider>
    )

    const { result, rerender } = renderHook(() => useContext(BCSCApiClientContext), { wrapper })

    await waitFor(() => {
      expect(result.current?.isClientReady).toBe(true)
      expect(result.current?.client).toBeDefined()
      expect(result.current?.error).toBeNull()
      expect(bcscApiClientMock.prototype.fetchEndpointsAndConfig).toHaveBeenCalledTimes(1)
    })

    Object.assign(result.current?.client || {}, { baseURL: 'singleton' })

    rerender({})

    await waitFor(() => {
      expect(result.current?.isClientReady).toBe(true)
      expect(result.current?.client).toBeDefined()
      expect(result.current?.client?.baseURL).toBe('singleton')
      expect(result.current?.error).toBeNull()
      expect(bcscApiClientMock.prototype.fetchEndpointsAndConfig).toHaveBeenCalledTimes(1)
    })
  })

  it('should handle initialization errors', async () => {
    const bifoldMock = jest.mocked(Bifold)
    const bcscApiClientMock = jest.mocked(BCSCApiClient)
    const factoryResetMock = jest.mocked(FactoryReset)

    const mockStore: any = {
      stateLoaded: true,
      developer: { environment: { iasApiBaseUrl: 'https://example.com' }, remoteDebugging: { sessionId: undefined } },
      bcscSecure: {
        refreshToken: 'mockRefreshToken',
        additionalEvidenceData: [],
      },
      bcsc: {},
    }
    const dispatchMock = jest.fn()
    const mockLogger = new MockLogger()
    factoryResetMock.useFactoryReset.mockReturnValue(jest.fn())
    bifoldMock.useServices.mockReturnValue([mockLogger])
    bifoldMock.useStore.mockReturnValue([mockStore, dispatchMock])

    bcscApiClientMock.prototype.fetchEndpointsAndConfig = jest
      .fn()
      .mockRejectedValue(new Error('Initialization failed'))

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ErrorAlertProvider>
        <BCSCStackProvider>
          <BCSCApiClientProvider>{children}</BCSCApiClientProvider>
        </BCSCStackProvider>
      </ErrorAlertProvider>
    )

    const { result } = renderHook(() => useContext(BCSCApiClientContext), { wrapper })

    await waitFor(() => {
      expect(result.current?.isClientReady).toBe(false)
      expect(result.current?.client).toBeNull()
      expect(result.current?.error).toBeDefined()
      expect(result.current?.error).toContain('Initialization failed')
      expect(bcscApiClientMock.prototype.fetchEndpointsAndConfig).toHaveBeenCalledTimes(1)
    })
  })

  it('should handle network errors gracefully during initialization', async () => {
    const bifoldMock = jest.mocked(Bifold)
    const bcscApiClientMock = jest.mocked(BCSCApiClient)
    const factoryResetMock = jest.mocked(FactoryReset)

    const mockStore: any = {
      stateLoaded: true,
      developer: { environment: { iasApiBaseUrl: 'https://example.com' }, remoteDebugging: { sessionId: undefined } },
      bcscSecure: {
        refreshToken: 'mockRefreshToken',
        additionalEvidenceData: [],
      },
      bcsc: {},
    }
    const dispatchMock = jest.fn()
    const mockLogger = new MockLogger()
    factoryResetMock.useFactoryReset.mockReturnValue(jest.fn())
    bifoldMock.useServices.mockReturnValue([mockLogger])
    bifoldMock.useStore.mockReturnValue([mockStore, dispatchMock])

    const mockError: any = new AxiosError()
    mockError.isNetworkError = true

    bcscApiClientMock.prototype.fetchEndpointsAndConfig = jest.fn().mockRejectedValue(mockError)

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ErrorAlertProvider>
        <BCSCStackProvider>
          <BCSCApiClientProvider>{children}</BCSCApiClientProvider>
        </BCSCStackProvider>
      </ErrorAlertProvider>
    )

    const { result } = renderHook(() => useContext(BCSCApiClientContext), { wrapper })

    await waitFor(() => {
      expect(result.current?.isClientReady).toBe(true)
      expect(result.current?.client).toBeInstanceOf(BCSCApiClient)
      expect(result.current?.error).toBeNull()
      expect(bcscApiClientMock.prototype.fetchEndpointsAndConfig).toHaveBeenCalledTimes(1)
    })
  })

  it.each([
    ['a request timeout', AppError.fromErrorDefinition(ErrorRegistry.SERVER_TIMEOUT)],
    ['a raw timeout', new AxiosError('timeout of 90000ms exceeded', 'ECONNABORTED')],
    [
      'a server error',
      AppError.fromErrorDefinition(ErrorRegistry.SERVER_ERROR, { cause: { response: { status: 503 } } }),
    ],
    [
      'a rejected certificate',
      AppError.fromErrorDefinition(ErrorRegistry.UNSECURED_NETWORK, {
        cause: new AxiosError('Network Error: Hostname <host> not verified:', 'ERR_NETWORK'),
        track: false,
      }),
    ],
  ])('should keep the client usable after %s during initialization', async (_, mockError) => {
    const bifoldMock = jest.mocked(Bifold)
    const bcscApiClientMock = jest.mocked(BCSCApiClient)
    const factoryResetMock = jest.mocked(FactoryReset)

    const mockStore: any = {
      stateLoaded: true,
      developer: { environment: { iasApiBaseUrl: 'https://example.com' }, remoteDebugging: { sessionId: undefined } },
      bcscSecure: {
        refreshToken: 'mockRefreshToken',
        additionalEvidenceData: [],
      },
      bcsc: {},
    }
    const dispatchMock = jest.fn()
    const mockLogger = new MockLogger()
    factoryResetMock.useFactoryReset.mockReturnValue(jest.fn())
    bifoldMock.useServices.mockReturnValue([mockLogger])
    bifoldMock.useStore.mockReturnValue([mockStore, dispatchMock])

    bcscApiClientMock.prototype.fetchEndpointsAndConfig = jest.fn().mockRejectedValue(mockError)

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ErrorAlertProvider>
        <BCSCStackProvider>
          <BCSCApiClientProvider>{children}</BCSCApiClientProvider>
        </BCSCStackProvider>
      </ErrorAlertProvider>
    )

    const { result } = renderHook(() => useContext(BCSCApiClientContext), { wrapper })

    await waitFor(() => {
      expect(result.current?.isClientReady).toBe(true)
      expect(result.current?.client).toBeInstanceOf(BCSCApiClient)
      expect(result.current?.error).toBeNull()
      expect(bcscApiClientMock.prototype.fetchEndpointsAndConfig).toHaveBeenCalledTimes(1)
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.stringContaining('using fallback endpoints'),
        expect.any(Object)
      )
    })
  })

  it('should re-attempt initialization if iasApiBaseUrl changes', async () => {
    const bifoldMock = jest.mocked(Bifold)
    const bcscApiClientMock = jest.mocked(BCSCApiClient)
    const factoryResetMock = jest.mocked(FactoryReset)
    const fetchMock = jest.fn()

    let store: any = {
      stateLoaded: true,
      developer: { environment: { iasApiBaseUrl: 'https://example.com' }, remoteDebugging: { sessionId: undefined } },
      bcscSecure: {
        refreshToken: 'mockRefreshToken',
        additionalEvidenceData: [],
      },
      bcsc: {},
    }
    const dispatchMock = jest.fn()
    const mockLogger = new MockLogger()
    factoryResetMock.useFactoryReset.mockReturnValue(jest.fn())
    bifoldMock.useServices.mockReturnValue([mockLogger])
    bifoldMock.useStore.mockImplementation(() => [store, dispatchMock])

    bcscApiClientMock.mockImplementation(
      () =>
        ({
          fetchEndpointsAndConfig: fetchMock,
          fetchJwk: jest.fn().mockResolvedValue(null),
          setErrorHandler: jest.fn(),
          baseURL: store.developer.environment.iasApiBaseUrl,
        }) as any
    )

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ErrorAlertProvider>
        <BCSCStackProvider>
          <BCSCApiClientProvider>{children}</BCSCApiClientProvider>
        </BCSCStackProvider>
      </ErrorAlertProvider>
    )

    const { result, rerender } = renderHook(() => useContext(BCSCApiClientContext), { wrapper })

    await waitFor(() => {
      expect(result.current?.client?.baseURL).toBe('https://example.com')
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    // replace store with new object before rerender
    store = {
      stateLoaded: true,
      developer: { environment: { iasApiBaseUrl: 'https://new.com' }, remoteDebugging: { sessionId: undefined } },
      bcscSecure: {
        refreshToken: 'mockRefreshToken',
        additionalEvidenceData: [],
      },
      bcsc: {},
    }

    rerender({})

    await waitFor(() => {
      expect(result.current?.client?.baseURL).toBe('https://new.com')
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })
  })

  it('marks an evidence 401 as handled after routing to the session expired screen', async () => {
    const bifoldMock = jest.mocked(Bifold)
    const bcscApiClientMock = jest.mocked(BCSCApiClient)
    const factoryResetMock = jest.mocked(FactoryReset)

    const mockStore: any = {
      stateLoaded: true,
      developer: { environment: { iasApiBaseUrl: 'https://example.com' }, remoteDebugging: { sessionId: undefined } },
      bcscSecure: {
        refreshToken: 'mockRefreshToken',
        additionalEvidenceData: [],
      },
      bcsc: {},
    }
    const setErrorHandler = jest.fn()
    const navigateAction = { type: 'NAVIGATE' }
    factoryResetMock.useFactoryReset.mockReturnValue(jest.fn())
    bifoldMock.useServices.mockReturnValue([new MockLogger()])
    bifoldMock.useStore.mockReturnValue([mockStore, jest.fn()])
    jest.mocked(CommonActions.navigate).mockReturnValue(navigateAction as any)

    bcscApiClientMock.prototype.fetchEndpointsAndConfig = jest.fn().mockResolvedValue(true)
    bcscApiClientMock.prototype.setErrorHandler = setErrorHandler

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ErrorAlertProvider>
        <BCSCStackProvider>
          <BCSCApiClientProvider>{children}</BCSCApiClientProvider>
        </BCSCStackProvider>
      </ErrorAlertProvider>
    )

    renderHook(() => useContext(BCSCApiClientContext), { wrapper })
    await waitFor(() => expect(setErrorHandler).toHaveBeenCalled())

    const error = AppError.fromErrorDefinition(ErrorRegistry.UNAUTHORIZED, { cause: new AxiosError() })
    setErrorHandler.mock.lastCall?.[0](error, {
      endpoint: 'https://example.com/evidence/v1/verifications',
      statusCode: 401,
      apiEndpoints: { evidence: 'https://example.com/evidence' },
    })

    expect(error.handled).toBe(true)
    expect(CommonActions.navigate).toHaveBeenCalledWith({ name: BCSCModals.VerificationSessionExpired })
    expect(useNavigation().dispatch).toHaveBeenCalledWith(navigateAction)
  })
})
