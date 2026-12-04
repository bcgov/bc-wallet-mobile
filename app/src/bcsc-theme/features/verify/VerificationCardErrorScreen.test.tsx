import { formatCalendarDate } from '@/bcsc-theme/utils/datetime-utils'
import { BasicAppContext } from '@mocks/helpers/app'
import { useRoute } from '@react-navigation/native'
import { render } from '@testing-library/react-native'
import React from 'react'
import VerificationCardErrorScreen from './VerificationCardErrorScreen'
import { DeviceAuthorizationError } from './deviceAuthorizationError'

// The test i18n has no locale string, which toLocaleDateString rejects
jest.mock('@/bcsc-theme/utils/datetime-utils', () => ({
  ...jest.requireActual('@/bcsc-theme/utils/datetime-utils'),
  formatCalendarDate: jest.fn(() => 'formatted birthdate'),
}))

describe('VerificationCardErrorScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('renders MismatchedSerial variant correctly', () => {
    jest.mocked(useRoute).mockReturnValue({
      key: 'test',
      name: 'BCSCVerificationCardError',
      params: { errorType: DeviceAuthorizationError.MismatchedSerial },
    })

    const tree = render(
      <BasicAppContext>
        <VerificationCardErrorScreen navigation={jest.fn() as any} />
      </BasicAppContext>
    )

    expect(tree).toMatchSnapshot()
  })

  it('shows the rejected card details passed by the caller', () => {
    jest.mocked(useRoute).mockReturnValue({
      key: 'test',
      name: 'BCSCVerificationCardError',
      params: {
        errorType: DeviceAuthorizationError.MismatchedSerial,
        serial: 'S00023254',
        birthdate: new Date(1990, 0, 31).toISOString(),
      },
    })

    render(
      <BasicAppContext>
        <VerificationCardErrorScreen navigation={jest.fn() as any} />
      </BasicAppContext>
    )

    // The test i18n returns bare keys, so the birthdate is checked at the formatter rather than in the text
    expect(jest.mocked(formatCalendarDate)).toHaveBeenCalledWith(new Date(1990, 0, 31), expect.any(String))
  })

  it('renders CardExpired variant correctly', () => {
    jest.mocked(useRoute).mockReturnValue({
      key: 'test',
      name: 'BCSCVerificationCardError',
      params: { errorType: DeviceAuthorizationError.CardExpired },
    })

    const tree = render(
      <BasicAppContext>
        <VerificationCardErrorScreen navigation={jest.fn() as any} />
      </BasicAppContext>
    )

    expect(tree).toMatchSnapshot()
  })
})
