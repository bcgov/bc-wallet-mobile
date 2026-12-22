import { testIdWithKey } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { render } from '@testing-library/react-native'
import React from 'react'
import TransferScanLockoutScreen from './TransferScanLockoutScreen'

jest.mock('./useTransferScanLockoutViewModel', () => ({
  useTransferScanLockoutViewModel: () => ({ isWaiting: true, minutes: 20, handleOpenHelp: jest.fn() }),
}))

describe('TransferScanLockoutScreen', () => {
  it('renders the heading and the wait, with no button', () => {
    const { getByText, getByTestId, queryByRole } = render(
      <BasicAppContext>
        <TransferScanLockoutScreen navigation={{} as any} />
      </BasicAppContext>
    )

    expect(getByText('BCSC.TransferInstructions.RateLimitedTitle')).toBeTruthy()
    expect(getByTestId(testIdWithKey('TransferRateLimitedMessage'))).toHaveTextContent(
      'BCSC.TransferInstructions.RateLimitedMinutes'
    )
    expect(queryByRole('button')).toBeNull()
  })
})
