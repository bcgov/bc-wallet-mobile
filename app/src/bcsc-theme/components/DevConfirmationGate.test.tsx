import { TestIds } from '@/test-ids/registry'
import { testIdWithKey } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { fireEvent, render } from '@testing-library/react-native'
import React from 'react'
import { Text } from 'react-native'
import DevConfirmationGate from './DevConfirmationGate'

// The react-native-device-info mock reports build number '142'
const inputId = testIdWithKey(TestIds.developer.confirmationGate.input)
const errorText = 'BCSC.DevConfirmationGate.Error'

const renderGate = () =>
  render(
    <BasicAppContext>
      <DevConfirmationGate>
        <Text testID="gated">Secret</Text>
      </DevConfirmationGate>
    </BasicAppContext>
  )

describe('DevConfirmationGate', () => {
  it('shows the build number input instead of the children until confirmed', () => {
    const { getByTestId, queryByTestId } = renderGate()

    expect(getByTestId(inputId)).toBeTruthy()
    expect(queryByTestId('gated')).toBeNull()
  })

  it('limits the input to the build number length', () => {
    const { getByTestId } = renderGate()

    expect(getByTestId(inputId).props.maxLength).toBe(3)
  })

  it('waits for every digit before checking', () => {
    const { getByTestId, queryByTestId, queryByText } = renderGate()

    fireEvent.changeText(getByTestId(inputId), '14')

    expect(queryByTestId('gated')).toBeNull()
    expect(queryByText(errorText)).toBeNull()
  })

  it('shows the children once the build number matches', () => {
    const { getByTestId, queryByTestId } = renderGate()

    fireEvent.changeText(getByTestId(inputId), '142')

    expect(getByTestId('gated')).toBeTruthy()
    expect(queryByTestId(inputId)).toBeNull()
  })

  it('clears the input and shows an error on a wrong build number', () => {
    const { getByTestId, getByText, queryByTestId } = renderGate()

    fireEvent.changeText(getByTestId(inputId), '999')

    expect(getByText(errorText)).toBeTruthy()
    expect(getByTestId(inputId).props.value).toBe('')
    expect(queryByTestId('gated')).toBeNull()
  })

  it('clears the error when the user types again', () => {
    const { getByTestId, queryByText } = renderGate()

    fireEvent.changeText(getByTestId(inputId), '999')
    fireEvent.changeText(getByTestId(inputId), '1')

    expect(queryByText(errorText)).toBeNull()
  })

  it('strips non-digits from the entry', () => {
    const { getByTestId } = renderGate()

    fireEvent.changeText(getByTestId(inputId), '1a42')

    expect(getByTestId('gated')).toBeTruthy()
  })
})
