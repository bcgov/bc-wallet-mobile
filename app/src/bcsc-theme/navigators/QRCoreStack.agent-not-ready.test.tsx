import { BCSCQRCoreScreens } from '@/bcsc-theme/types/navigators'
import { initialState } from '@/store'
import { TestIds } from '@/test-ids/registry'
import { testIdWithKey } from '@bifold/core'
import AgentProvider from '@bifold/react-hooks'
import { BasicAppContext } from '@mocks/helpers/app'
import { fireEvent, render } from '@testing-library/react-native'
import React from 'react'

import { useBCSCAgent } from '../features/agent'
import { useCardStatus } from '../hooks/useCardStatus'
import QRCoreStack from './QRCoreStack'

// The shared mock of this package hands every caller an agent. These tests need Bifold's own hooks,
// which throw while the provider holds none.
jest.unmock('@bifold/react-hooks')

let capturedNavigatorProps: { children?: React.ReactNode } | undefined

jest.mock('@react-navigation/bottom-tabs', () => {
  const Navigator = (props: { children?: React.ReactNode }) => {
    capturedNavigatorProps = props
    return null
  }
  const Screen = () => null
  return {
    createBottomTabNavigator: () => ({ Navigator, Screen }),
  }
})
jest.mock('@/bcsc-theme/contexts/ServerStatusContext', () => ({
  useServerStatus: () => ({ isAvailable: true }),
}))
jest.mock('../hooks/useCardStatus', () => ({
  useCardStatus: jest.fn(),
}))
jest.mock('../features/agent/BCSCAgentProvider', () => ({
  __esModule: true,
  default: () => null,
  useBCSCAgent: jest.fn(),
}))

type TabScreen = React.ReactElement<{ name: string; component: React.ComponentType }>

describe('QRCoreStack while the agent is not ready', () => {
  beforeEach(() => {
    capturedNavigatorProps = undefined
    jest.mocked(useCardStatus).mockReturnValue({ isActivelyVerified: true, isExpired: false } as never)
  })

  // What the navigator registers for the "My QR code" tab, which only developer mode shows
  const getDisplayTab = () => {
    render(
      <BasicAppContext
        initialStateOverride={{ preferences: { ...initialState.preferences, developerModeEnabled: true } }}
      >
        <QRCoreStack />
      </BasicAppContext>
    )
    const screens = React.Children.toArray(capturedNavigatorProps?.children) as TabScreen[]
    const display = screens.find((screen) => screen.props.name === BCSCQRCoreScreens.Display)
    if (!display) {
      throw new Error('The display tab is not registered')
    }

    return display.props.component
  }

  // BifoldScope keeps the provider mounted without an agent until the BCSC agent is ready
  const renderWithoutAgent = (Display: React.ComponentType) =>
    render(
      <BasicAppContext>
        <AgentProvider agent={undefined}>
          <Display />
        </AgentProvider>
      </BasicAppContext>
    )

  it('shows the QR display tab loading, instead of throwing, while the agent starts', () => {
    jest.mocked(useBCSCAgent).mockReturnValue({ agent: null, loading: true, error: null } as never)

    const view = renderWithoutAgent(getDisplayTab())

    expect(view.getByTestId(testIdWithKey(TestIds.main.qrDisplay.loading))).toBeTruthy()
  })

  it('offers a retry on the QR display tab when the agent failed to start', () => {
    const retry = jest.fn()
    jest
      .mocked(useBCSCAgent)
      .mockReturnValue({ agent: null, loading: false, error: new Error('start failed'), retry } as never)

    const view = renderWithoutAgent(getDisplayTab())
    fireEvent.press(view.getByTestId(testIdWithKey(TestIds.common.agentRetry)))

    expect(retry).toHaveBeenCalledTimes(1)
  })
})
