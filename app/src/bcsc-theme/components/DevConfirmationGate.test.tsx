import { TestIds } from '@/test-ids/registry'
import { testIdWithKey } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { fireEvent, render } from '@testing-library/react-native'
import React from 'react'
import { Text } from 'react-native'
import DevConfirmationGate from './DevConfirmationGate'

// The react-native-device-info mock reports build number '142'
const inputId = testIdWithKey(TestIds.developer.confirmationGate.input)
const errorId = `${inputId}-subtext`

const renderGate = () =>
  render(
    <BasicAppContext>
      <DevConfirmationGate>
        <Text testID="gated">Secret</Text>
      </DevConfirmationGate>
    </BasicAppContext>
  )

describe('DevConfirmationGate', () => {
  it('shows the build number cells instead of the children until confirmed', () => {
    const { getByTestId, queryByTestId } = renderGate()

    expect(getByTestId(inputId)).toBeTruthy()
    expect(queryByTestId('gated')).toBeNull()
  })

  it('waits for every digit before checking', () => {
    const { getByTestId, queryByTestId } = renderGate()

    fireEvent.changeText(getByTestId(inputId), '14')

    expect(queryByTestId('gated')).toBeNull()
    expect(queryByTestId(errorId)).toBeNull()
  })

  it('shows the children once the build number matches', () => {
    const { getByTestId, queryByTestId } = renderGate()

    fireEvent.changeText(getByTestId(inputId), '142')

    expect(getByTestId('gated')).toBeTruthy()
    expect(queryByTestId(inputId)).toBeNull()
  })

  it('clears the cells and shows an error on a wrong build number', () => {
    const { getByTestId, queryByTestId } = renderGate()

    fireEvent.changeText(getByTestId(inputId), '999')

    expect(getByTestId(errorId)).toBeTruthy()
    expect(getByTestId(inputId).props.value).toBe('')
    expect(queryByTestId('gated')).toBeNull()
  })

  it('clears the error when the user types again', () => {
    const { getByTestId, queryByTestId } = renderGate()

    fireEvent.changeText(getByTestId(inputId), '999')
    fireEvent.changeText(getByTestId(inputId), '1')

    expect(queryByTestId(errorId)).toBeNull()
  })

  it('strips non-digits from the entry', () => {
    const { getByTestId, queryByTestId } = renderGate()

    fireEvent.changeText(getByTestId(inputId), '1a4')

    expect(getByTestId(inputId).props.value).toBe('14')
    expect(queryByTestId(errorId)).toBeNull()
  })
})
