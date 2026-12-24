import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import { ErrorAlertProvider } from '@/contexts/ErrorAlertContext'
import { initialState } from '@/store'
import { testIdWithKey } from '@bifold/core'
import { useNavigation } from '@mocks/custom/@react-navigation/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, fireEvent, render } from '@testing-library/react-native'
import { default as React } from 'react'
import { ScrollView, TextInput } from 'react-native'
import ManualSerialScreen from './ManualSerialScreen'

const mockUpdateSerialAndBirthdate = jest.fn().mockResolvedValue(undefined)

// The real hook reads the saved serial from the seeded store; only its write is replaced
jest.mock('@/bcsc-theme/state/card-info/useCardInfo', () => {
  const actual = jest.requireActual('@/bcsc-theme/state/card-info/useCardInfo')
  return {
    useCardInfo: () => ({ ...actual.useCardInfo(), updateSerialAndBirthdate: mockUpdateSerialAndBirthdate }),
  }
})

describe('ManualSerial', () => {
  let mockNavigation: any

  beforeEach(() => {
    mockNavigation = useNavigation()
    jest.clearAllMocks()
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('renders correctly', () => {
    const tree = render(
      <BasicAppContext>
        <ErrorAlertProvider>
          <ManualSerialScreen navigation={mockNavigation as never} />
        </ErrorAlertProvider>
      </BasicAppContext>
    )

    expect(tree).toMatchSnapshot()
  })

  it('jumps to and focuses the serial field when the serial is invalid', async () => {
    const scrollToSpy = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(jest.fn())
    const focusSpy = jest.spyOn(TextInput.prototype, 'focus')
    const tree = render(
      <BasicAppContext>
        <ErrorAlertProvider>
          <ManualSerialScreen navigation={mockNavigation as never} />
        </ErrorAlertProvider>
      </BasicAppContext>
    )

    fireEvent(tree.getByTestId('com.ariesbifold:id/serial-input'), 'layout', { nativeEvent: { layout: { y: 80 } } })
    await act(async () => {
      fireEvent.press(tree.getByTestId(testIdWithKey('Continue')))
    })

    expect(scrollToSpy).toHaveBeenCalledWith({ y: 80, animated: false })
    expect(focusSpy.mock.instances.map((i: any) => i.props.testID)).toEqual(['com.ariesbifold:id/serial-input'])
    scrollToSpy.mockRestore()
    focusSpy.mockRestore()
  })

  const renderScreen = (serial?: string) =>
    render(
      <BasicAppContext initialStateOverride={{ bcscSecure: { ...initialState.bcscSecure, serial } }}>
        <ErrorAlertProvider>
          <ManualSerialScreen navigation={mockNavigation as never} />
        </ErrorAlertProvider>
      </BasicAppContext>
    )

  it('pre-fills the field with the saved serial', () => {
    const tree = renderScreen('S12345678')

    expect(tree.getByTestId('com.ariesbifold:id/serial-input').props.value).toBe('S12345678')
  })

  it('saves a valid serial, then moves on to the birthdate', async () => {
    const tree = renderScreen()

    fireEvent.changeText(tree.getByTestId('com.ariesbifold:id/serial-input'), 'S12345678')
    await act(async () => {
      fireEvent.press(tree.getByTestId(testIdWithKey('Continue')))
    })

    expect(mockUpdateSerialAndBirthdate).toHaveBeenCalledWith({ serial: 'S12345678' })
    expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.EnterBirthdate)
  })
})
