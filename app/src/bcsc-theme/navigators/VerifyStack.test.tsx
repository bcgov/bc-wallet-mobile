import * as Bifold from '@bifold/core'
import { render } from '@testing-library/react-native'
import React from 'react'
import { TermsOfUseUpdated } from '../features/modal/TermsOfUseUpdated'
import { BCSCModals, BCSCScreens } from '../types/navigators'
import VerifyStack from './VerifyStack'

// Partial: screen modules build themes from the real exports when imported
jest.mock('@bifold/core', () => ({
  ...jest.requireActual('@bifold/core'),
  useStore: jest.fn(),
  useTheme: jest.fn(() => ({})),
  useDefaultStackOptions: jest.fn(() => ({})),
}))
jest.mock('@react-navigation/stack', () => {
  // Registered, not rendered: the tests read which routes the navigator offers
  const Screen = () => null
  Screen.displayName = 'Screen'
  const Navigator = ({ children }: any) => children
  Navigator.displayName = 'Navigator'
  const Group = ({ children }: any) => children
  Group.displayName = 'Group'
  return {
    createStackNavigator: () => ({ Navigator, Screen, Group }),
    Navigator,
    Screen,
  }
})
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
// A menu that carries its options, so a test can read which rows a screen asks for
jest.mock('../components/FloatingHelpMenuHeaderButton', () => ({
  ...jest.requireActual('../components/FloatingHelpMenuHeaderButton'),
  createVerifyHelpMenuButton: (options: object) => Object.assign(() => null, { menuOptions: options }),
}))
jest.mock('./stack-utils', () => ({
  getDefaultModalOptions: jest.fn(() => ({})),
}))
jest.mock('../contexts/BCSCStackContext', () => ({
  useBCSCStack: jest.fn(),
}))
jest.mock('../state/evidence/useEvidence', () => ({
  useEvidence: () => ({ clearAdditionalEvidence: jest.fn() }),
}))
jest.mock('../hooks/useSystemChecks', () => ({
  SystemCheckScope: { VERIFY: 'VERIFY' },
  useSystemChecks: jest.fn(),
}))
jest.mock('../features/verification-response/useVerificationResponseListener', () => ({
  useVerificationResponseListener: jest.fn(),
}))
jest.mock('../utils/resume-step-route', () => ({
  getResumeStepRoute: () => ({ name: 'IdentitySelection' }),
}))

describe('VerifyStack', () => {
  beforeEach(() => {
    jest.mocked(Bifold.useStore).mockReturnValue([{ bcsc: {}, bcscSecure: {} }, jest.fn()] as any)
  })

  const findScreen = (name: string, props: React.ComponentProps<typeof VerifyStack> = {}) =>
    render(<VerifyStack {...props} />)
      .UNSAFE_queryAllByType(jest.requireMock('@react-navigation/stack').Screen)
      .find((screen) => screen.props.name === name)

  it.each<[string, React.ComponentProps<typeof VerifyStack>, string]>([
    ["the user's resume step", {}, 'IdentitySelection'],
    ['the verify prompt when it is due', { showVerifyPrompt: true }, BCSCScreens.VerifyPrompt],
    ['session recovery when the registration is lost', { registrationLost: true }, BCSCScreens.SessionRecovery],
  ])('opens on %s', (_name, props, firstScreen) => {
    const { Navigator } = jest.requireMock('@react-navigation/stack')

    const navigator = render(<VerifyStack {...props} />).UNSAFE_getByType(Navigator)

    expect(navigator.props.initialRouteName).toBe(firstScreen)
  })

  it('offers neither Back to home nor Restart verification when the registration is lost', () => {
    const screen = findScreen(BCSCScreens.SessionRecovery, { registrationLost: true })

    expect(screen?.props.options.headerRight.menuOptions).toEqual({ showBackToHome: false })
  })

  it("leaves session recovery on the stack's own menu otherwise", () => {
    const screen = findScreen(BCSCScreens.SessionRecovery)

    expect(screen?.props.options).not.toHaveProperty('headerRight')
  })

  it("registers the Terms of Use prompt, which the main stack's check can raise after the user left Home to verify", () => {
    const screen = findScreen(BCSCModals.TermsOfUseUpdated)

    expect(screen?.props.component).toBe(TermsOfUseUpdated)
    // Blocking, as on the main stack: no swipe dismisses it before the user accepts
    expect(screen?.props.options).toMatchObject({ gestureEnabled: false })
  })
})
