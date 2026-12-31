import BCSCApiClient from '@/bcsc-theme/api/client'
import type { TokenResponse } from '@/bcsc-theme/api/hooks/useTokenApi'
import { BCSCApiClientContext } from '@/bcsc-theme/contexts/BCSCApiClientContext'
import { AppEventCode } from '@/events/appEventCode'
import { BCSCSecureState, initialState } from '@/store'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import {
  clearRegistration,
  deleteToken,
  getAuthorizationRequest,
  NativeAuthorizationRequest,
  setAuthorizationRequest,
  setRegistration,
  setToken,
  TokenType,
} from 'react-native-bcsc-core'
import { useTokens } from './useTokens'

const heldTokens: TokenResponse = {
  access_token: 'access-1',
  refresh_token: 'refresh-1',
  id_token: 'id-1',
  expires_in: 3600,
  scope: 'openid',
  token_type: 'Bearer',
}
const newTokens: TokenResponse = {
  ...heldTokens,
  access_token: 'access-2',
  refresh_token: 'refresh-2',
  id_token: 'id-2',
}
const newRegistration = {
  clientId: 'client-2',
  issuer: 'https://issuer.example.com',
  registrationAccessToken: 'registration-2',
}

// The code Android uses when it reports a failed delete; iOS never reports one
const tokenDeleteError = Object.assign(new Error('storage unavailable'), { code: 'E_TOKEN_DELETE_ERROR' })

const buildClient = () => {
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
  const client = new BCSCApiClient('https://example.com', logger as never)
  client.tokens = heldTokens
  return client
}

const renderWithTokens = (
  tokens: Partial<BCSCSecureState> = { refreshToken: 'refresh-1', registrationAccessToken: 'registration-1' },
  client: BCSCApiClient | null = buildClient()
) => {
  const { result } = renderHook(() => useTokens(), {
    wrapper: ({ children }: PropsWithChildren) => (
      <BasicAppContext initialStateOverride={{ bcscSecure: { ...initialState.bcscSecure, ...tokens } }}>
        <BCSCApiClientContext.Provider value={{ client, isClientReady: client !== null, error: null }}>
          {children}
        </BCSCApiClientContext.Provider>
      </BasicAppContext>
    ),
  })
  return { result, client }
}

describe('useTokens', () => {
  it('returns the saved tokens', () => {
    const { result } = renderWithTokens()

    expect(result.current.refreshToken).toBe('refresh-1')
    expect(result.current.registrationAccessToken).toBe('registration-1')
  })

  it('returns no tokens when none are saved', () => {
    const { result } = renderWithTokens({})

    expect(result.current.refreshToken).toBeUndefined()
    expect(result.current.registrationAccessToken).toBeUndefined()
  })

  it('returns the new refresh token, and the API client the whole response, once tokens are saved', async () => {
    const { result, client } = renderWithTokens()

    await act(async () => {
      await result.current.updateTokens(newTokens)
    })

    expect(result.current.refreshToken).toBe('refresh-2')
    expect(client?.tokens).toEqual(newTokens)
  })

  it('keeps the refresh token when a response has none, as native storage does', async () => {
    const { result } = renderWithTokens()

    await act(async () => {
      await result.current.updateTokens({ ...newTokens, refresh_token: undefined } as unknown as TokenResponse)
    })

    expect(result.current.refreshToken).toBe('refresh-1')
  })

  it('has no tokens but the registration access token once they are cleared', async () => {
    const { result, client } = renderWithTokens()

    await act(async () => {
      await result.current.clearTokens()
    })

    expect(result.current.refreshToken).toBeUndefined()
    expect(client?.tokens).toBeUndefined()
    expect(result.current.registrationAccessToken).toBe('registration-1')
  })

  it('returns the registration access token once a registration is saved, and none once it is cleared', async () => {
    const { result } = renderWithTokens()

    await act(async () => {
      await result.current.saveRegistration(newRegistration)
    })
    expect(result.current.registrationAccessToken).toBe('registration-2')

    await act(async () => {
      await result.current.clearRegistration()
    })
    expect(result.current.registrationAccessToken).toBeUndefined()
  })

  it('has no tokens at all once a registration is cleared, as they were issued to it', async () => {
    const { result, client } = renderWithTokens()

    await act(async () => {
      await result.current.clearRegistration()
    })

    expect(result.current.registrationAccessToken).toBeUndefined()
    expect(result.current.refreshToken).toBeUndefined()
    expect(client?.tokens).toBeUndefined()
  })

  it('has no tokens when a refresh started before the registration was cleared finishes afterwards', async () => {
    const { result, client } = renderWithTokens()
    let finishRefresh: (tokens: TokenResponse) => void = () => {}
    jest.spyOn(client as any, 'fetchTokens').mockReturnValueOnce(
      new Promise<TokenResponse>((resolve) => {
        finishRefresh = resolve
      })
    )
    const refresh = client?.getTokensForRefreshToken('refresh-1')

    await act(async () => {
      await result.current.clearRegistration()
    })
    finishRefresh(newTokens)
    await refresh

    expect(client?.tokens).toBeUndefined()
  })

  it('saves and clears the tokens before the API client exists', async () => {
    const { result } = renderWithTokens({}, null)

    await act(async () => {
      await result.current.updateTokens(newTokens)
    })
    expect(result.current.refreshToken).toBe('refresh-2')

    await act(async () => {
      await result.current.clearTokens()
    })
    expect(result.current.refreshToken).toBeUndefined()
  })

  it('rejects a save that storage cannot keep, so the caller can report it', async () => {
    jest.mocked(setToken).mockRejectedValueOnce(new Error('storage unavailable'))
    const { result } = renderWithTokens()

    await act(async () => {
      await expect(result.current.updateTokens(newTokens)).rejects.toThrow()
    })

    // Still usable this session: only the next unlock would miss it
    expect(result.current.refreshToken).toBe('refresh-2')
  })

  it('rejects a clear that storage cannot complete, and keeps the tokens', async () => {
    jest.mocked(deleteToken).mockRejectedValueOnce(tokenDeleteError)
    const { result, client } = renderWithTokens()

    await act(async () => {
      await expect(result.current.clearTokens()).rejects.toMatchObject({ appEvent: AppEventCode.TOKEN_DELETE_FAILED })
    })

    expect(result.current.refreshToken).toBe('refresh-1')
    expect(client?.tokens).toEqual(heldTokens)
  })

  it('rejects a registration that storage cannot save, and keeps the previous one', async () => {
    jest.mocked(setRegistration).mockRejectedValueOnce(new Error('storage unavailable'))
    const { result } = renderWithTokens()

    await act(async () => {
      await expect(result.current.saveRegistration(newRegistration)).rejects.toThrow()
    })

    expect(result.current.registrationAccessToken).toBe('registration-1')
  })

  it('rejects a registration clear that storage cannot complete, and keeps the token', async () => {
    jest.mocked(clearRegistration).mockRejectedValueOnce(new Error('storage unavailable'))
    const { result } = renderWithTokens()

    await act(async () => {
      await expect(result.current.clearRegistration()).rejects.toThrow()
    })

    expect(result.current.registrationAccessToken).toBe('registration-1')
  })

  it('keeps the registration when its tokens cannot be deleted', async () => {
    jest.mocked(deleteToken).mockRejectedValueOnce(tokenDeleteError)
    const { result } = renderWithTokens()

    await act(async () => {
      await expect(result.current.clearRegistration()).rejects.toMatchObject({
        appEvent: AppEventCode.TOKEN_DELETE_FAILED,
      })
    })

    expect(result.current.registrationAccessToken).toBe('registration-1')
  })

  // Pins the native save, and goes when the tokens move into the store. Unlock reads back everything but the
  // access token, which nothing reads
  describe('native save', () => {
    it('saves the refresh and access tokens', async () => {
      const { result } = renderWithTokens()

      await act(async () => {
        await result.current.updateTokens(newTokens)
      })

      expect(setToken).toHaveBeenCalledTimes(2)
      expect(setToken).toHaveBeenCalledWith(TokenType.Refresh, 'refresh-2')
      expect(setToken).toHaveBeenCalledWith(TokenType.Access, 'access-2')
    })

    it('deletes the tokens before it clears the registration, as iOS stores them under its client ID', async () => {
      const { result } = renderWithTokens()

      await act(async () => {
        await result.current.clearRegistration()
      })

      expect(deleteToken).toHaveBeenCalledTimes(2)
      const lastTokenDelete = Math.max(...jest.mocked(deleteToken).mock.invocationCallOrder)
      expect(lastTokenDelete).toBeLessThan(jest.mocked(clearRegistration).mock.invocationCallOrder[0])
    })

    it('saves the registration access token together with its client ID and issuer', async () => {
      const { result } = renderWithTokens()

      await act(async () => {
        await result.current.saveRegistration(newRegistration)
      })

      expect(setRegistration).toHaveBeenCalledTimes(1)
      expect(setRegistration).toHaveBeenCalledWith('client-2', 'https://issuer.example.com', 'registration-2')
    })

    // Unlock fills a missing client ID in from this copy, so left behind it would bring the cleared one back
    it('removes the client ID carried over from v3 before it clears the registration', async () => {
      jest.mocked(getAuthorizationRequest).mockResolvedValueOnce({
        clientID: 'v3-client',
        deviceCode: 'device-code',
      } as NativeAuthorizationRequest)
      const { result } = renderWithTokens()

      await act(async () => {
        await result.current.clearRegistration()
      })

      expect(setAuthorizationRequest).toHaveBeenCalledWith({ deviceCode: 'device-code' })
      expect(clearRegistration).toHaveBeenCalledTimes(1)
      expect(jest.mocked(setAuthorizationRequest).mock.invocationCallOrder[0]).toBeLessThan(
        jest.mocked(clearRegistration).mock.invocationCallOrder[0]
      )
    })

    it('keeps the registration when that client ID cannot be removed', async () => {
      jest.mocked(getAuthorizationRequest).mockRejectedValueOnce(new Error('storage unavailable'))
      const { result } = renderWithTokens()

      await act(async () => {
        await expect(result.current.clearRegistration()).rejects.toThrow()
      })

      expect(clearRegistration).not.toHaveBeenCalled()
      expect(result.current.registrationAccessToken).toBe('registration-1')
    })
  })
})
