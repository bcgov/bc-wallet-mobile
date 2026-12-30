import { AppError } from '@/errors/appError'
import { AppEventCode } from '@/events/appEventCode'
import type { BifoldLogger } from '@bifold/core'
import { deleteToken, getToken, getTokenWithDiagnostics, setToken, TokenInfo, TokenType } from 'react-native-bcsc-core'
import {
  deleteSessionTokens,
  readRefreshToken,
  readRefreshTokenWithDiagnostic,
  saveSessionTokens,
} from './token-storage'

jest.mock('react-native-bcsc-core')

const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() } as unknown as BifoldLogger

// Realistic values, so the no-leak check below cannot pass just because the values are short
const REFRESH_TOKEN = 'eyJhbGciOiJSUzI1NiJ9.refresh-token.signature'
const ACCESS_TOKEN = 'eyJhbGciOiJSUzI1NiJ9.access-token.signature'

const storedRefreshToken: TokenInfo = { id: 'token-1', type: TokenType.Refresh, token: REFRESH_TOKEN, created: 0 }

const nativeError = (code: string) => Object.assign(new Error(`native ${code}`), { code })

describe('readRefreshToken', () => {
  it('returns the stored refresh token', async () => {
    jest.mocked(getToken).mockResolvedValueOnce(storedRefreshToken)

    await expect(readRefreshToken()).resolves.toBe(REFRESH_TOKEN)
    expect(getToken).toHaveBeenCalledWith(TokenType.Refresh)
  })

  it('returns undefined when none is stored', async () => {
    jest.mocked(getToken).mockResolvedValueOnce(null)

    await expect(readRefreshToken()).resolves.toBeUndefined()
  })
})

describe('readRefreshTokenWithDiagnostic', () => {
  it('returns the stored refresh token', async () => {
    jest.mocked(getTokenWithDiagnostics).mockResolvedValueOnce({ token: storedRefreshToken })

    await expect(readRefreshTokenWithDiagnostic()).resolves.toEqual({ refreshToken: REFRESH_TOKEN })
    expect(getTokenWithDiagnostics).toHaveBeenCalledWith(TokenType.Refresh)
  })

  it('returns the native reason when none is stored', async () => {
    jest.mocked(getTokenWithDiagnostics).mockResolvedValueOnce({ token: null, diagnostic: '-25300' })

    await expect(readRefreshTokenWithDiagnostic()).resolves.toEqual({ diagnostic: '-25300' })
  })
})

describe('saveSessionTokens', () => {
  it('saves the refresh and access tokens', async () => {
    await saveSessionTokens({ refreshToken: REFRESH_TOKEN, accessToken: ACCESS_TOKEN }, logger)

    expect(setToken).toHaveBeenCalledTimes(2)
    expect(setToken).toHaveBeenCalledWith(TokenType.Refresh, REFRESH_TOKEN)
    expect(setToken).toHaveBeenCalledWith(TokenType.Access, ACCESS_TOKEN)
  })

  it.each([
    ['refresh', { accessToken: ACCESS_TOKEN }, TokenType.Access, ACCESS_TOKEN],
    ['access', { refreshToken: REFRESH_TOKEN }, TokenType.Refresh, REFRESH_TOKEN],
  ])('leaves the stored %s token alone when a save has none', async (_label, tokens, savedType, savedToken) => {
    await saveSessionTokens(tokens, logger)

    expect(setToken).toHaveBeenCalledTimes(1)
    expect(setToken).toHaveBeenCalledWith(savedType, savedToken)
  })

  it('rejects with the mapped error when a save is rejected', async () => {
    jest.mocked(setToken).mockRejectedValueOnce(nativeError('E_TOKEN_SAVE_ERROR'))

    const failure = saveSessionTokens({ refreshToken: REFRESH_TOKEN }, logger)

    await expect(failure).rejects.toBeInstanceOf(AppError)
    await expect(failure).rejects.toMatchObject({ appEvent: AppEventCode.TOKEN_SAVE_FAILED })
  })

  it('logs the outcome, never a token', async () => {
    await saveSessionTokens({ refreshToken: REFRESH_TOKEN, accessToken: ACCESS_TOKEN }, logger)

    const logged = JSON.stringify([logger.info, logger.warn, logger.error].flatMap((fn) => jest.mocked(fn).mock.calls))
    expect(logged).toContain('Tokens persisted')
    expect(logged).not.toContain(REFRESH_TOKEN)
    expect(logged).not.toContain(ACCESS_TOKEN)
  })
})

describe('deleteSessionTokens', () => {
  it('deletes the refresh and access tokens, never the registration access token on its own', async () => {
    await deleteSessionTokens()

    expect(deleteToken).toHaveBeenCalledTimes(2)
    expect(deleteToken).toHaveBeenCalledWith(TokenType.Refresh)
    expect(deleteToken).toHaveBeenCalledWith(TokenType.Access)
  })

  it('rejects with the mapped error when a delete is rejected', async () => {
    jest.mocked(deleteToken).mockRejectedValueOnce(nativeError('E_TOKEN_DELETE_ERROR'))

    const failure = deleteSessionTokens()

    await expect(failure).rejects.toBeInstanceOf(AppError)
    await expect(failure).rejects.toMatchObject({ appEvent: AppEventCode.TOKEN_DELETE_FAILED })
  })
})
