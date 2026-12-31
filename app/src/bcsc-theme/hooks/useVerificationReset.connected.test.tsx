import BCSCApiClient from '@/bcsc-theme/api/client'
import { BCSCApiClientContext } from '@/bcsc-theme/contexts/BCSCApiClientContext'
import { useVerificationReset } from '@/bcsc-theme/hooks/useVerificationReset'
import { makeJwt } from '@/bcsc-theme/utils/__fixtures__/jwt'
import { AppEventCode } from '@/events/appEventCode'
import { initialBCSCSecureState } from '@/store'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, renderHook } from '@testing-library/react-native'
import React, { PropsWithChildren } from 'react'
import { deleteToken, getAccount, getToken, TokenType } from 'react-native-bcsc-core'

// The real reset, store and API client: only the registration calls to IAS and the alert are faked
jest.mock('@/bcsc-theme/services/hooks/useRegistrationService', () => ({
  useRegistrationService: () => ({
    deleteRegistration: jest.fn().mockResolvedValue({ success: true }),
    createRegistration: jest.fn().mockResolvedValue({}),
  }),
}))
const mockFactoryResetAlert = jest.fn()
jest.mock('@/hooks/useAlerts', () => ({
  useAlerts: () => ({ factoryResetAlert: (...args: unknown[]) => mockFactoryResetAlert(...args) }),
}))
jest.mock('@react-navigation/core', () => ({
  ...jest.requireActual('@react-navigation/core'),
  useNavigation: () => ({}),
}))

const unexpired = 4102444800 // the year 2100
const oldTokens = {
  access_token: makeJwt({ exp: unexpired, jti: 'old-access' }),
  refresh_token: makeJwt({ exp: unexpired, jti: 'old-refresh' }),
  id_token: 'old-id-token',
}

const resetDevice = async () => {
  jest.mocked(getAccount).mockResolvedValue({ issuer: 'https://issuer.example.com', clientID: 'client-1' } as never)
  jest
    .mocked(getToken)
    .mockImplementation(async (type) => ({ id: `${type}`, type, token: 'stored', created: 0 }) as never)

  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
  const client = new BCSCApiClient('https://example.com', logger as never)
  client.tokens = oldTokens as never

  const wrapper = ({ children }: PropsWithChildren) => (
    <BasicAppContext
      initialStateOverride={{
        bcscSecure: { ...initialBCSCSecureState, isHydrated: true, refreshToken: oldTokens.refresh_token },
      }}
    >
      <BCSCApiClientContext.Provider value={{ client, isClientReady: true, error: null }}>
        {children}
      </BCSCApiClientContext.Provider>
    </BasicAppContext>
  )
  const { result } = renderHook(() => useVerificationReset(), { wrapper })

  let succeeded: boolean | undefined
  await act(async () => {
    succeeded = await result.current()
  })

  return { client, succeeded }
}

describe('the tokens after a verification reset', () => {
  it('succeeds and deletes both stored tokens', async () => {
    const { succeeded } = await resetDevice()

    expect(succeeded).toBe(true)
    expect(mockFactoryResetAlert).not.toHaveBeenCalled()
    expect(deleteToken).toHaveBeenCalledWith(TokenType.Access)
    expect(deleteToken).toHaveBeenCalledWith(TokenType.Refresh)
  })

  it('leaves the API client no token of the deleted registration', async () => {
    const { client } = await resetDevice()

    expect(client.tokens).toBeUndefined()
  })

  it('refuses an access token until the device is verified again', async () => {
    const { client } = await resetDevice()

    await expect(client.getAccessToken()).rejects.toMatchObject({
      appEvent: AppEventCode.ERR_119_TOKEN_UNEXPECTEDLY_NULL,
    })
  })
})
