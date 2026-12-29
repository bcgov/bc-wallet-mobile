import { TestIds } from '@/test-ids/registry'
import { testIdWithKey } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { render } from '@testing-library/react-native'
import React from 'react'
import { HeaderBackButton } from './HeaderBackButton'

const renderButton = (testID?: string) =>
  render(
    <BasicAppContext>
      <HeaderBackButton testID={testID} accessibilityLabel="Back" />
    </BasicAppContext>
  )

describe('HeaderBackButton', () => {
  it('has the shared back ID when the stack gives it none', () => {
    expect(renderButton().getByTestId(testIdWithKey(TestIds.common.back))).toBeTruthy()
  })

  it('keeps an ID it is given', () => {
    expect(renderButton('OtherBack').getByTestId('OtherBack')).toBeTruthy()
  })
})
