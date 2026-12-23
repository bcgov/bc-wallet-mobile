import { HelpCentreUrl } from '@/constants'
import { TestIds } from '@/test-ids/registry'
import { testIdWithKey } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { fireEvent, render } from '@testing-library/react-native'
import React from 'react'
import TransferScanLockoutScreen from './TransferScanLockoutScreen'

const mockHandleOpenHelp = jest.fn()
jest.mock('./useTransferScanLockoutViewModel', () => ({
  useTransferScanLockoutViewModel: () => ({ isWaiting: true, minutes: 20, handleOpenHelp: mockHandleOpenHelp }),
}))

// The shared mock drops the interpolation values and the links inside `Trans`
jest.mock('react-i18next', () => ({
  ...jest.requireActual('react-i18next'),
  useTranslation: () => ({
    t: (key: string, options?: { count: number }) => (options ? `${key} ${options.count}` : key),
  }),
  Trans: ({ components }: { components: Record<string, React.ReactElement> }) =>
    Object.entries(components).map(([key, link]) => jest.requireActual('react').cloneElement(link, { key })),
}))

const renderScreen = () =>
  render(
    <BasicAppContext>
      <TransferScanLockoutScreen navigation={{} as any} />
    </BasicAppContext>
  )

describe('TransferScanLockoutScreen', () => {
  it('renders the heading and the minutes left, with no button', () => {
    const { getByText, getByTestId, queryByRole } = renderScreen()

    expect(getByText('BCSC.TransferInstructions.RateLimitedTitle')).toBeTruthy()
    expect(getByTestId(testIdWithKey(TestIds.shared.transferScanLockout.message))).toHaveTextContent(
      'BCSC.TransferInstructions.RateLimitedMinutes 20'
    )
    expect(queryByRole('button')).toBeNull()
  })

  it.each([
    [
      TestIds.shared.transferScanLockout.quickSetupHelp,
      HelpCentreUrl.QUICK_SETUP_OF_ADDITIONAL_DEVICES,
      'HelpCentre.Title',
    ],
    [TestIds.shared.transferScanLockout.contactUs, HelpCentreUrl.CONTACT_US, 'BCSC.Screens.ContactUs'],
  ])('opens the help page from the %s link', (testId, url, title) => {
    const { getByTestId } = renderScreen()

    fireEvent.press(getByTestId(testIdWithKey(testId)))

    expect(mockHandleOpenHelp).toHaveBeenCalledWith(url, title)
  })
})
