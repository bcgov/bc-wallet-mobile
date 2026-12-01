import ReservedSpace from '@/bcsc-theme/components/ReservedSpace'
import { useBCSCActivity } from '@/bcsc-theme/contexts/BCSCActivityContext'
import { PAIRING_CODE_LENGTH as CELL_COUNT } from '@/constants'
import { ThemedText, useTheme } from '@bifold/core'
import React, { Fragment, useCallback } from 'react'
import { FocusEvent, StyleSheet, TextInputProps, View } from 'react-native'
import { CodeField, Cursor, useClearByFocusCell } from 'react-native-confirmation-code-field'

const CELL_HEIGHT = 56
const CELL_WIDTH = 52
const CELL_BORDER_WIDTH = 2
const CELL_BORDER_RADIUS = 12
const CELL_LINE_HEIGHT = CELL_HEIGHT - CELL_BORDER_WIDTH * 2
const UNDERLINE_CELL_WIDTH = 34
const UNDERLINE_CELL_GAP = 10

type CodeInputVariant = 'outlined' | 'borderless' | 'underline'

interface CodeInputProps {
  value: string
  onChange: (value: string) => void
  error?: string | null
  onErrorClear?: () => void
  separator?: boolean
  variant?: CodeInputVariant
  textInputProps?: TextInputProps
  /** Holds room for this text below the cells so an error never moves the layout; the error shows red and centred. */
  reserveErrorSpaceFor?: string
}

const CodeInput = ({
  value,
  onChange,
  error,
  onErrorClear,
  separator,
  variant = 'outlined',
  textInputProps,
  reserveErrorSpaceFor,
}: CodeInputProps) => {
  const { ColorPalette, Spacing, Inputs, TextTheme } = useTheme()
  const isUnderline = variant === 'underline'
  const { reportActivity } = useBCSCActivity() ?? {}

  const onChangeText = useCallback(
    (text: string) => {
      reportActivity?.()
      onErrorClear?.()
      const sanitized = text.replace(/\s+/g, '')
      if (sanitized.length > CELL_COUNT) {
        onChange(sanitized.slice(0, CELL_COUNT))
        return
      }
      onChange(sanitized)
    },
    [onChange, onErrorClear, reportActivity]
  )

  const [props, getCellOnLayoutHandler] = useClearByFocusCell({
    value,
    setValue: onChangeText,
  })

  const handleFocus = useCallback(
    (e: FocusEvent) => {
      onErrorClear?.()
      textInputProps?.onFocus?.(e)
    },
    [onErrorClear, textInputProps]
  )

  const styles = StyleSheet.create({
    root: {
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      gap: isUnderline ? UNDERLINE_CELL_GAP : Spacing.xs,
    },
    cell: {
      width: isUnderline ? UNDERLINE_CELL_WIDTH : CELL_WIDTH,
      height: CELL_HEIGHT,
      lineHeight: CELL_LINE_HEIGHT,
      fontSize: 32,
      backgroundColor: ColorPalette.grayscale.white,
      textAlign: 'center',
      textAlignVertical: 'center',
      borderRadius: isUnderline ? 0 : CELL_BORDER_RADIUS,
      borderWidth: variant === 'borderless' ? 0 : CELL_BORDER_WIDTH,
      borderColor: ColorPalette.grayscale.lightGrey,
      color: ColorPalette.grayscale.darkGrey,
      includeFontPadding: false,
      ...(isUnderline && {
        fontSize: 24,
        fontFamily: TextTheme.bold.fontFamily,
        color: TextTheme.normal.color,
        borderTopWidth: 0,
        borderLeftWidth: 0,
        borderRightWidth: 0,
        borderBottomWidth: CELL_BORDER_WIDTH,
      }),
    },
    cellFocused: {
      borderColor: Inputs.inputSelected.borderColor,
    },
    cellError: {
      borderColor: ColorPalette.semantic.error,
    },
    separator: {
      fontSize: 32,
      lineHeight: CELL_HEIGHT,
      textAlign: 'center',
      color: ColorPalette.brand.primary,
      ...(isUnderline && {
        fontSize: 16,
        fontFamily: TextTheme.bold.fontFamily,
        color: TextTheme.normal.color,
      }),
    },
    subtext: {
      marginTop: Spacing.sm,
    },
    reservedSubtext: {
      marginTop: Spacing.xs,
    },
    reservedError: {
      color: ColorPalette.semantic.error,
      textAlign: 'center',
    },
  })

  const subtextTestID = `${textInputProps?.testID}-subtext`

  return (
    <View>
      <CodeField
        {...props}
        value={value}
        onChangeText={onChangeText}
        onFocus={handleFocus}
        cellCount={CELL_COUNT}
        // The library defaults maxLength={cellCount}, which is enforced natively on the RAW string
        // before onChangeText can strip whitespace. iOS Voice Control dictation inserts a smart
        // leading space when appending to existing text (e.g. "A" + "BCDEF" -> "A BCDEF" = 7 chars),
        // so the native cap truncates the last real character ("5 of 6"). We give the field headroom
        // for whitespace artifacts and let onChangeText sanitize + slice to CELL_COUNT instead.
        maxLength={CELL_COUNT * 2}
        rootStyle={styles.root}
        renderCell={({ index, symbol, isFocused }) => (
          <Fragment key={index}>
            {/* Fixed-size digit cells do not follow the OS font scale (same policy as PINInput): the
                24-32pt glyphs are already large, and scaled text would be clipped by the cell box. */}
            {separator && index === CELL_COUNT / 2 && (
              <ThemedText style={styles.separator} maxFontSizeMultiplier={1}>
                {'\u2013'}
              </ThemedText>
            )}
            <ThemedText
              style={[styles.cell, isFocused && styles.cellFocused, error && !isFocused && styles.cellError]}
              onLayout={getCellOnLayoutHandler(index)}
              maxFontSizeMultiplier={1}
            >
              {symbol || (isFocused ? <Cursor /> : null)}
            </ThemedText>
          </Fragment>
        )}
        {...textInputProps}
      />
      {reserveErrorSpaceFor === undefined ? (
        error && (
          <ThemedText style={styles.subtext} variant={'labelSubtitle'} testID={subtextTestID}>
            {error}
          </ThemedText>
        )
      ) : (
        <ReservedSpace
          reserveFor={reserveErrorSpaceFor}
          variant={'labelSubtitle'}
          textStyle={styles.reservedError}
          style={styles.reservedSubtext}
        >
          {error ? (
            <ThemedText
              variant={'labelSubtitle'}
              style={styles.reservedError}
              accessibilityLiveRegion={'polite'}
              testID={subtextTestID}
            >
              {error}
            </ThemedText>
          ) : null}
        </ReservedSpace>
      )}
    </View>
  )
}

export default CodeInput
