import BCSCApiClient from '@/bcsc-theme/api/client'
import type { TokenResponse } from '@/bcsc-theme/api/hooks/useTokenApi'
import { BCSCApiClientContext } from '@/bcsc-theme/contexts/BCSCApiClientContext'
import { useVerificationState } from '@/bcsc-theme/state/verification/useVerificationState'
import { BCSCEvent, BCSCReason } from '@/bcsc-theme/utils/id-token'
import { CredentialMetadata, initialBCSCSecureState, initialState } from '@/store'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, renderHook } from '@testing-library/react-native'
import React, { PropsWithChildren } from 'react'
import { deleteToken, getAccount, getToken, TokenType } from 'react-native-bcsc-core'
import { useRegistrationService } from './useRegistrationService'

// The real service, tokens hook, store and API client: only the registration calls to IAS are faked
jest.mock('@/bcsc-theme/api/hooks/useRegistrationApi', () => ({
  __esModule: true,
  default: () => ({
    deleteRegistration: jest.fn().mockResolvedValue({ success: true }),
    createRegistration: jest.fn().mockResolvedValue({}),
  }),
}))

const oldTokens: TokenResponse = {
  access_token: 'old-access',
  refresh_token: 'old-refresh',
  id_token: 'old-id',
  expires_in: 3600,
  scope: 'openid',
  token_type: 'Bearer',
}

const expiredCard: CredentialMetadata = {
  fullName: 'TESTER, STEVE',
  bcscEvent: BCSCEvent.Expire,
  bcscReason: BCSCReason.ExpiredBySystem,
  deviceCount: 1,
  deviceLimit: 5,
  cardType: 'Combined',
  lastUpdated: 1_700_000_000,
}

const renderWithOldTokens = (credentialMetadata?: CredentialMetadata) => {
  jest.mocked(getAccount).mockResolvedValue({ issuer: 'https://issuer.example.com', clientID: 'client-1' } as never)
  jest
    .mocked(getToken)
    .mockImplementation(async (type) => ({ id: `${type}`, type, token: 'stored', created: 0 }) as never)

  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
  const client = new BCSCApiClient('https://example.com', logger as never)
  client.tokens = oldTokens

  const { result } = renderHook(() => ({ service: useRegistrationService(), verification: useVerificationState() }), {
    wrapper: ({ children }: PropsWithChildren) => (
      <BasicAppContext
        initialStateOverride={{
          bcsc: { ...initialState.bcsc, credentialMetadata },
          bcscSecure: { ...initialBCSCSecureState, isHydrated: true, refreshToken: oldTokens.refresh_token },
        }}
      >
        <BCSCApiClientContext.Provider value={{ client, isClientReady: true, error: null }}>
          {children}
        </BCSCApiClientContext.Provider>
      </BasicAppContext>
    ),
  })
  return { result, client }
}

describe('the tokens after a registration cycle', () => {
  it('deletes both stored tokens and leaves the API client none', async () => {
    const { result, client } = renderWithOldTokens()

    await act(async () => {
      await result.current.service.cycleRegistration()
    })

    expect(deleteToken).toHaveBeenCalledWith(TokenType.Access)
    expect(deleteToken).toHaveBeenCalledWith(TokenType.Refresh)
    expect(client.tokens).toBeUndefined()
  })

  // Otherwise a card scan after an abandoned transfer would end at "Setup Complete"
  it('no longer counts the device as verified by IAS', async () => {
    const { result } = renderWithOldTokens()
    expect(result.current.verification.isDeviceVerifiedByIas).toBe(true)

    await act(async () => {
      await result.current.service.cycleRegistration()
    })

    expect(result.current.verification.isDeviceVerifiedByIas).toBe(false)
  })

  // Otherwise every scan of a new card would end back at the setup question
  it('no longer asks for a fresh start because the old card expired', async () => {
    const { result } = renderWithOldTokens(expiredCard)
    expect(result.current.verification.needsFreshStart).toBe(true)

    await act(async () => {
      await result.current.service.cycleRegistration()
    })

    expect(result.current.verification.needsFreshStart).toBe(false)
  })
})
