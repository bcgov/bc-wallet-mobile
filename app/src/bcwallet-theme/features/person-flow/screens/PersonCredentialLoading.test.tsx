import { initialState } from '@/store'
import { TestIds } from '@/test-ids/registry'
import { testIdWithKey } from '@bifold/core'
import AgentProvider from '@bifold/react-hooks'
import { useNavigation } from '@mocks/custom/@react-navigation/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, render } from '@testing-library/react-native'
import React from 'react'

import { connectToIASAgent } from '../utils/BCIDHelper'
import PersonCredentialLoading from './PersonCredentialLoading'

const mockUseOptionalAgent = jest.fn()

// Bifold's own hooks rather than the shared mock, which hands every caller an agent: the real ones
// throw while the provider holds none. A test can still hand the screen an agent through
// `mockUseOptionalAgent`, because mounting the provider with one takes a working Credo agent.
jest.mock('@bifold/react-hooks', () => {
  const actual = jest.requireActual('@bifold/react-hooks')

  return {
    __esModule: true,
    ...actual,
    useOptionalAgent: () => {
      const context = actual.useOptionalAgent()
      return mockUseOptionalAgent() ?? context
    },
  }
})

// A stable `t`, as in the app. The shared mock hands out a new one on every render, and the screen's
// connect effect depends on it, so it would connect again on each render.
jest.mock('react-i18next', () => {
  const t = (key: string) => key
  const result = { t, i18n: { language: 'en', changeLanguage: jest.fn(), t } }
  return { useTranslation: () => result, Trans: () => null, initReactI18next: { type: '3rdParty', init: jest.fn() } }
})

jest.mock('../utils/BCIDHelper', () => ({
  connectToIASAgent: jest.fn(),
  authenticateWithServiceCard: jest.fn(),
  initiateAppToAppFlow: jest.fn(),
}))

describe('PersonCredentialLoading', () => {
  const agent = { name: 'an agent' }
  let navigation: ReturnType<typeof useNavigation>
  const makeTree = () => (
    <BasicAppContext>
      <AgentProvider agent={undefined}>
        <PersonCredentialLoading navigation={navigation as never} route={{} as never} />
      </AgentProvider>
    </BasicAppContext>
  )

  beforeEach(() => {
    navigation = useNavigation()
    mockUseOptionalAgent.mockReturnValue(undefined)
    jest.mocked(connectToIASAgent).mockResolvedValue({ connectionId: 'connection-1' })
  })

  it('shows its progress screen, instead of throwing, while there is no agent', () => {
    const view = render(makeTree())

    expect(view.getByTestId(testIdWithKey(TestIds.bcwallet.personCredentialLoading.requestProcessing))).toBeTruthy()
    expect(connectToIASAgent).not.toHaveBeenCalled()
  })

  it('connects to the IAS agent once there is an agent', async () => {
    const view = render(makeTree())

    mockUseOptionalAgent.mockReturnValue({ agent, loading: false })
    await act(async () => {
      view.rerender(makeTree())
    })

    expect(connectToIASAgent).toHaveBeenCalledTimes(1)
    expect(connectToIASAgent).toHaveBeenCalledWith(
      agent,
      initialState.developer.environment.iasAgentInviteUrl,
      expect.any(String)
    )
  })

  it('connects straight away, and once, when the agent is already there', async () => {
    mockUseOptionalAgent.mockReturnValue({ agent, loading: false })

    const view = render(makeTree())
    await act(async () => {})
    view.rerender(makeTree())

    expect(connectToIASAgent).toHaveBeenCalledTimes(1)
  })
})
