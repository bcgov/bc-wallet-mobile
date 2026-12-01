import { BCThemeNames, PAIRING_CODE_LENGTH } from '@/constants'
import { themes } from '@/theme'
import { testIdWithKey } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { fireEvent, render } from '@testing-library/react-native'
import React from 'react'
import { StyleSheet, Text } from 'react-native'
import CodeInput from './CodeInput'

// BasicAppContext renders with the BC Wallet theme
const testTheme = themes.find((theme) => theme.themeName === BCThemeNames.BCWallet)!

describe('CodeInput', () => {
  const mockOnChange = jest.fn()

  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('truncates input to the cell count when sanitized length exceeds it', () => {
    const { getByTestId } = render(
      <BasicAppContext>
        <CodeInput value="" onChange={mockOnChange} textInputProps={{ testID: testIdWithKey('CodeInput') }} />
      </BasicAppContext>
    )

    const input = getByTestId(testIdWithKey('CodeInput'))

    fireEvent.changeText(input, '1 2 3 4 5 6 7')

    expect(mockOnChange).toHaveBeenCalledWith('123456')
  })

  it('keeps the fixed-size cells and the separator at 1x font scale, like PINInput', () => {
    const { UNSAFE_getAllByType } = render(
      <BasicAppContext>
        <CodeInput value="123" onChange={mockOnChange} separator />
      </BasicAppContext>
    )

    const fixedSizeTexts = UNSAFE_getAllByType(Text).filter((text) => text.props.maxFontSizeMultiplier === 1)

    expect(fixedSizeTexts).toHaveLength(PAIRING_CODE_LENGTH + 1)
  })

  it('truncates input to a custom cellCount', () => {
    const { getByTestId } = render(
      <BasicAppContext>
        <CodeInput
          value=""
          onChange={mockOnChange}
          cellCount={3}
          textInputProps={{ testID: testIdWithKey('CodeInput') }}
        />
      </BasicAppContext>
    )

    fireEvent.changeText(getByTestId(testIdWithKey('CodeInput')), '12345')

    expect(mockOnChange).toHaveBeenCalledWith('123')
  })

  it('renders one cell per cellCount', () => {
    const { UNSAFE_getAllByType } = render(
      <BasicAppContext>
        <CodeInput value="" onChange={mockOnChange} cellCount={4} />
      </BasicAppContext>
    )

    const cells = UNSAFE_getAllByType(Text).filter((text) => text.props.maxFontSizeMultiplier === 1)

    expect(cells).toHaveLength(4)
  })

  describe('error border on the focused cell', () => {
    const renderFocused = (value: string) => {
      const utils = render(
        <BasicAppContext>
          <CodeInput
            value={value}
            onChange={mockOnChange}
            error="Wrong code"
            cellCount={3}
            textInputProps={{ testID: testIdWithKey('CodeInput') }}
          />
        </BasicAppContext>
      )
      fireEvent(utils.getByTestId(testIdWithKey('CodeInput')), 'focus')
      const cells = utils.UNSAFE_getAllByType(Text).filter((text) => text.props.maxFontSizeMultiplier === 1)
      return cells.map((cell) => StyleSheet.flatten(cell.props.style).borderColor)
    }

    it('stays red while the input is empty', () => {
      const [first] = renderFocused('')

      expect(first).toBe(testTheme.ColorPalette.semantic.error)
    })

    it('turns to the selected colour once something is typed', () => {
      const [first, focused, last] = renderFocused('1')

      expect(first).toBe(testTheme.ColorPalette.semantic.error)
      expect(focused).toBe(testTheme.Inputs.inputSelected.borderColor)
      expect(last).toBe(testTheme.ColorPalette.semantic.error)
    })
  })
})
