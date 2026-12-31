import { BCSCModals } from '@/bcsc-theme/types/navigators'
import { testIdWithKey } from '@bifold/core'
import { useNavigation } from '@mocks/@react-navigation/native'
import { BasicAppContext } from '@mocks/helpers/app'
import { fireEvent, render } from '@testing-library/react-native'
import React from 'react'
import NotificationActionCard from './NotificationActionCard'

const mockUseServerStatus = jest.fn()
jest.mock('@/bcsc-theme/contexts/ServerStatusContext', () => ({
  useServerStatus: () => mockUseServerStatus(),
}))

describe('NotificationActionCard', () => {
  const baseProps = {
    title: 'Action title',
    description: 'Action description',
    buttonTitle: 'Take action',
    onPress: jest.fn(),
  }

  const renderCard = (props = {}) =>
    render(
      <BasicAppContext>
        <NotificationActionCard {...baseProps} {...props} />
      </BasicAppContext>
    )

  beforeEach(() => {
    jest.clearAllMocks()
    mockUseServerStatus.mockReturnValue({ isAvailable: true, hasChecked: true })
  })

  it('renders the title and description', () => {
    const { getByTestId } = renderCard()

    expect(getByTestId(testIdWithKey('HeaderText'))).toBeTruthy()
    expect(getByTestId(testIdWithKey('BodyText'))).toBeTruthy()
  })

  it('calls onPress when the action button is pressed', () => {
    const { getByTestId } = renderCard()

    fireEvent.press(getByTestId(testIdWithKey('ViewNotification')))

    expect(baseProps.onPress).toHaveBeenCalledTimes(1)
  })

  it('shows the dismiss button when onClose is provided', () => {
    const onClose = jest.fn()
    const { getByTestId } = renderCard({ onClose })

    expect(getByTestId(testIdWithKey('DismissNotification'))).toBeTruthy()
  })

  it('does not show the dismiss button when onClose is omitted', () => {
    const { queryByTestId } = renderCard()

    expect(queryByTestId(testIdWithKey('DismissNotification'))).toBeNull()
  })

  it('calls onClose when the dismiss button is pressed', () => {
    const onClose = jest.fn()
    const { getByTestId } = renderCard({ onClose })

    fireEvent.press(getByTestId(testIdWithKey('DismissNotification')))

    expect(onClose).toHaveBeenCalledTimes(1)
  })

  describe('requiresServerStatus', () => {
    it('runs onPress normally when IAS is available', () => {
      const { getByTestId } = renderCard({ requiresServerStatus: true })

      fireEvent.press(getByTestId(testIdWithKey('ViewNotification')))

      expect(baseProps.onPress).toHaveBeenCalledTimes(1)
    })

    it('opens the service outage screen instead of onPress when IAS is down', () => {
      mockUseServerStatus.mockReturnValue({ isAvailable: false, hasChecked: true })
      const { getByTestId } = renderCard({ requiresServerStatus: true })

      fireEvent.press(getByTestId(testIdWithKey('ViewNotification')))

      expect(baseProps.onPress).not.toHaveBeenCalled()
      expect(useNavigation().navigate).toHaveBeenCalledWith(BCSCModals.ServiceOutage)
    })

    it.each([
      ['runs onPress', true, 1, 0],
      ['opens the service outage screen', false, 0, 1],
    ])('waits on the button for the first status, then %s', (_label, isAvailable, presses, outages) => {
      mockUseServerStatus.mockReturnValue({ isAvailable: true, hasChecked: false })
      const { getByTestId, rerender } = renderCard({ requiresServerStatus: true })

      fireEvent.press(getByTestId(testIdWithKey('ViewNotification')))
      expect(getByTestId(testIdWithKey('ViewNotification'))).toBeDisabled()
      expect(baseProps.onPress).not.toHaveBeenCalled()

      mockUseServerStatus.mockReturnValue({ isAvailable, hasChecked: true })
      rerender(
        <BasicAppContext>
          <NotificationActionCard {...baseProps} requiresServerStatus />
        </BasicAppContext>
      )

      expect(baseProps.onPress).toHaveBeenCalledTimes(presses)
      expect(useNavigation().navigate).toHaveBeenCalledTimes(outages)
    })

    it('ignores IAS status when requiresServerStatus is not set', () => {
      mockUseServerStatus.mockReturnValue({ isAvailable: false, hasChecked: true })
      const { getByTestId } = renderCard()

      fireEvent.press(getByTestId(testIdWithKey('ViewNotification')))

      expect(baseProps.onPress).toHaveBeenCalledTimes(1)
    })
  })

  it('renders correctly', () => {
    const tree = renderCard()

    expect(tree).toMatchSnapshot()
  })
})
