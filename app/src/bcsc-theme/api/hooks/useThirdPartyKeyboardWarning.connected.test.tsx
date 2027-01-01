import { BasicAppContext } from '@mocks/helpers/app'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import React from 'react'
import { Keyboard, Platform } from 'react-native'
import { isThirdPartyKeyboardActive } from 'react-native-bcsc-core'
import useThirdPartyKeyboardWarning from './useThirdPartyKeyboardWarning'

// The shared mock has no keyboard check
jest.mock('react-native-bcsc-core', () => ({
  ...jest.requireActual('../../../../__mocks__/react-native-bcsc-core'),
  isThirdPartyKeyboardActive: jest.fn(),
}))

// One `t` for every render, as the library gives: the shared mock's new one each time would re-subscribe the
// listener and hide a stale "already shown" value
jest.mock('react-i18next', () => {
  const t = (key: string) => key
  return { ...jest.requireActual('react-i18next'), useTranslation: () => ({ t }) }
})

const WARNING_TITLE = 'Alerts.ThirdPartyKeyboard.Title'

const Host = () => {
  useThirdPartyKeyboardWarning()
  return null
}

describe('useThirdPartyKeyboardWarning', () => {
  const originalOS = Platform.OS
  const listeners = new Set<() => void>()
  const showKeyboard = () => act(async () => listeners.forEach((listener) => listener()))

  beforeEach(() => {
    Platform.OS = 'android'
    jest.mocked(isThirdPartyKeyboardActive).mockResolvedValue(true)
    jest.spyOn(Keyboard, 'addListener').mockImplementation((_event, listener) => {
      const onShow = listener as () => void
      listeners.add(onShow)
      return { remove: () => listeners.delete(onShow) } as never
    })
  })

  afterEach(() => {
    Platform.OS = originalOS
    listeners.clear()
    jest.restoreAllMocks()
  })

  it('warns when the first keyboard shows, and not again', async () => {
    render(
      <BasicAppContext>
        <Host />
      </BasicAppContext>
    )

    await showKeyboard()
    expect(screen.getByText(WARNING_TITLE)).toBeTruthy()
    fireEvent.press(screen.getByText('Alerts.ThirdPartyKeyboard.Action1'))
    expect(screen.queryByText(WARNING_TITLE)).toBeNull()

    await showKeyboard()

    expect(screen.queryByText(WARNING_TITLE)).toBeNull()
  })
})
