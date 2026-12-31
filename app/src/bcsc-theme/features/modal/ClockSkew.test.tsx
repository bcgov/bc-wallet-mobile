import { TestIds } from '@/test-ids/registry'
import { testIdWithKey } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { fireEvent, render } from '@testing-library/react-native'
import React from 'react'
import { ClockSkew } from './ClockSkew'

const mockHandleOpenSettings = jest.fn()
jest.mock('./useClockSkewViewModel', () => ({
  useClockSkewViewModel: () => ({ handleOpenSettings: mockHandleOpenSettings }),
}))

describe('ClockSkew', () => {
  it('shows the clock guidance and opens settings from its button', () => {
    const tree = render(
      <BasicAppContext>
        <ClockSkew />
      </BasicAppContext>
    )

    expect(tree.getByText('BCSC.Modals.ClockSkew.Header')).toBeTruthy()
    expect(tree.getByText('BCSC.Modals.ClockSkew.TimeZoneHeader')).toBeTruthy()
    fireEvent.press(tree.getByTestId(testIdWithKey(TestIds.systemModal.shared.button)))

    expect(mockHandleOpenSettings).toHaveBeenCalledTimes(1)
  })
})
