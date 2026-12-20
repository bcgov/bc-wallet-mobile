/* eslint-disable @typescript-eslint/no-explicit-any */
import { fireEvent, render, screen } from '@testing-library/react-native'
import React from 'react'
import { Alert } from 'react-native'

import EditContactNameScreen from './EditContactNameScreen'

const mockUseConnectionById = jest.fn()
const mockRenameContact = jest.fn()
const mockGoBack = jest.fn()

jest.mock('@bifold/react-hooks', () => ({
  useConnectionById: (id: string) => mockUseConnectionById(id),
}))

// Applies the same fallback order as the real hook: saved name, label, alias, ID.
let mockSavedNames: Record<string, string> = {}

jest.mock('@/bcsc-theme/state/contacts/useContacts', () => ({
  useContacts: () => ({
    getContactName: (record: any) =>
      (record && (mockSavedNames[record.id] || record.theirLabel || record.alias || record.id)) || '',
    renameContact: mockRenameContact,
  }),
}))

jest.mock('@bifold/core', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports
  const ReactInFactory = require('react')
  return {
    ThemedText: ({ children }: any) => ReactInFactory.createElement('Text', null, children),
    // changeText on the stand-in bypasses maxLength, as it does on the real input
    LimitedTextInput: ({ defaultValue, handleChangeText, testID }: any) =>
      ReactInFactory.createElement('TextInput', { testID, defaultValue, onChangeText: handleChangeText }),
    testIdWithKey: (k: string) => `id/${k}`,
    useTheme: () => ({ Spacing: { xs: 2, sm: 4, md: 8, lg: 16 } }),
  }
})

jest.mock('@/bcsc-theme/components/ActionScreenLayout', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports
  const ReactInFactory = require('react')
  return {
    ActionScreenLayout: ({ children, onPressPrimaryAction, onPressSecondaryAction }: any) =>
      ReactInFactory.createElement(
        'View',
        null,
        children,
        ReactInFactory.createElement('Pressable', { testID: 'save', onPress: onPressPrimaryAction }),
        ReactInFactory.createElement('Pressable', { testID: 'cancel', onPress: onPressSecondaryAction })
      ),
  }
})

const route = { params: { connectionId: 'conn-1' } } as any
const navigation = { goBack: mockGoBack } as any
const renderScreen = () => render(<EditContactNameScreen navigation={navigation} route={route} />)
const nameInput = () => screen.getByTestId('id/NameInput')

describe('EditContactNameScreen', () => {
  let alertSpy: jest.SpyInstance

  beforeEach(() => {
    mockRenameContact.mockReset()
    mockGoBack.mockReset()
    mockSavedNames = {}
    mockUseConnectionById.mockReset().mockReturnValue({ id: 'conn-1', theirLabel: 'Acme Corp' })
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined)
  })

  afterEach(() => {
    alertSpy.mockRestore()
  })

  it('starts with the name the contact shows today', () => {
    renderScreen()
    expect(nameInput().props.defaultValue).toBe('Acme Corp')
  })

  it('starts with the name the user gave the contact when there is one', () => {
    mockSavedNames = { 'conn-1': 'Sam' }
    renderScreen()

    expect(nameInput().props.defaultValue).toBe('Sam')
  })

  it('saves the name without surrounding spaces and goes back', () => {
    renderScreen()
    fireEvent.changeText(nameInput(), '  Alex  ')
    fireEvent.press(screen.getByTestId('save'))

    expect(mockRenameContact).toHaveBeenCalledWith('conn-1', 'Alex')
    expect(mockGoBack).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['51 characters', 'a'.repeat(51)],
  ])('shows an alert and stays on the screen when the name is %s', (_case, text) => {
    renderScreen()
    fireEvent.changeText(nameInput(), text)
    fireEvent.press(screen.getByTestId('save'))

    expect(alertSpy).toHaveBeenCalledTimes(1)
    expect(mockRenameContact).not.toHaveBeenCalled()
    expect(mockGoBack).not.toHaveBeenCalled()
  })

  it('saves a name of 50 characters', () => {
    renderScreen()
    fireEvent.changeText(nameInput(), 'a'.repeat(50))
    fireEvent.press(screen.getByTestId('save'))

    expect(mockRenameContact).toHaveBeenCalledWith('conn-1', 'a'.repeat(50))
  })

  it('goes back without renaming when cancelled', () => {
    renderScreen()
    fireEvent.changeText(nameInput(), 'Alex')
    fireEvent.press(screen.getByTestId('cancel'))

    expect(mockGoBack).toHaveBeenCalledTimes(1)
    expect(mockRenameContact).not.toHaveBeenCalled()
  })
})
