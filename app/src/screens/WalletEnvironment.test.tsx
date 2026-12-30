import { BCState } from '@/store'
import { testIdWithKey, useStore } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, fireEvent, render } from '@testing-library/react-native'
import { IASEnvironment } from '@utils/environment'
import React from 'react'
import WalletEnvironment from './WalletEnvironment'

describe('WalletEnvironment', () => {
  it('saves the chosen environment and closes', async () => {
    let latest: BCState | undefined
    const ReadStore = () => {
      const [state] = useStore<BCState>()
      latest = state
      return null
    }
    const shouldDismissModal = jest.fn()
    const { getByTestId } = render(
      <BasicAppContext>
        <WalletEnvironment shouldDismissModal={shouldDismissModal} />
        <ReadStore />
      </BasicAppContext>
    )

    await act(async () => {
      fireEvent.press(getByTestId(testIdWithKey(IASEnvironment.QA.name.toLocaleLowerCase())))
    })

    expect(latest?.developer.environment).toEqual(IASEnvironment.QA)
    expect(shouldDismissModal).toHaveBeenCalledTimes(1)
  })
})
