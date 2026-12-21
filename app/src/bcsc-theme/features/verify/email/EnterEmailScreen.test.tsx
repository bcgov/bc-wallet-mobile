import { BCSC_EMAIL_NOT_PROVIDED } from '@/constants'
import { ErrorAlertProvider } from '@/contexts/ErrorAlertContext'
import { AppError, ErrorCategory, ErrorRegistry } from '@/errors'
import { AppEventCode } from '@/events/appEventCode'
import { AccountSetupType, BCState, initialState } from '@/store'
import { testIdWithKey } from '@bifold/core'
import { useNavigation } from '@mocks/custom/@react-navigation/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { CommonActions } from '@react-navigation/native'
import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import { AxiosError } from 'axios'
import React from 'react'
import { Alert, ScrollView, TextInput } from 'react-native'
import { BCSCCardProcess } from 'react-native-bcsc-core'
import { BCSCScreens } from '../../../types/navigators'
import { getResumeStepRoute } from '../../../utils/resume-step-route'
import EnterEmailScreen from './EnterEmailScreen'

const mockCreateEmailVerification = jest.fn()
const mockUpdateEmail = jest.fn().mockResolvedValue(undefined)
const mockUpdateUserSkippedEmailVerification = jest.fn().mockResolvedValue(undefined)

jest.mock('@/bcsc-theme/api/hooks/useApi', () => {
  return {
    __esModule: true,
    default: jest.fn(() => ({
      evidence: {
        createEmailVerification: mockCreateEmailVerification,
      },
    })),
  }
})

// Reads come from the seeded store; only the writes are stubbed
jest.mock('@/bcsc-theme/state/account-flags/useAccountFlags', () => {
  const actual = jest.requireActual('@/bcsc-theme/state/account-flags/useAccountFlags')
  return {
    useAccountFlags: () => ({
      ...actual.useAccountFlags(),
      updateEmail: mockUpdateEmail,
      updateUserSkippedEmailVerification: mockUpdateUserSkippedEmailVerification,
    }),
  }
})

describe('EnterEmailScreen', () => {
  let mockNavigation: any

  beforeEach(() => {
    jest.clearAllMocks()
    mockNavigation = useNavigation()

    jest.spyOn(Alert, 'alert')
    jest.spyOn(console, 'log').mockImplementation(() => {})
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.restoreAllMocks()
    jest.useRealTimers()
  })

  describe('Rendering', () => {
    it('should match snapshot', () => {
      const tree = render(
        <BasicAppContext>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.BCSCPhoto } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

      expect(tree.toJSON()).toMatchSnapshot()
    })

    it('should render correctly', () => {
      const { getByText } = render(
        <BasicAppContext>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.BCSCPhoto } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

      expect(getByText('BCSC.EnterEmail.EnterEmailAddress')).toBeTruthy()
      expect(getByText('BCSC.EnterEmail.EmailDescription1')).toBeTruthy()
      expect(getByText('BCSC.EnterEmail.EmailDescription2')).toBeTruthy()
    })

    it('should display description 1 for Other card type', () => {
      const { getByText } = render(
        <BasicAppContext>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.NonBCSC } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

      expect(getByText('BCSC.EnterEmail.EmailDescription1')).toBeTruthy()
    })

    it('should display Skip button for non-Other card types i.e BCSCPhoto', () => {
      const { getByTestId } = render(
        <BasicAppContext>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.BCSCPhoto } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

      expect(getByTestId(testIdWithKey('SkipEmail'))).toBeTruthy()
    })

    it('should not display Skip button for Other card type', () => {
      const { queryByTestId } = render(
        <BasicAppContext>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.NonBCSC } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

      expect(queryByTestId(testIdWithKey('SkipEmail'))).toBeNull()
    })

    it('should render the email input with no placeholder text', () => {
      const { getByTestId } = render(
        <BasicAppContext>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.NonBCSC } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

      const emailInput = getByTestId('com.ariesbifold:id/email-input')
      expect(emailInput.props.placeholder).toBeUndefined()
    })
  })

  describe('Email validation', () => {
    it('should show error when submitting empty email', async () => {
      const { getByTestId, getByText } = render(
        <BasicAppContext>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.BCSCPhoto } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

      const continueButton = getByTestId(testIdWithKey('Continue'))
      act(() => {
        fireEvent.press(continueButton)
      })

      await waitFor(() => {
        expect(getByText('BCSC.EmailConfirmation.EmailError')).toBeTruthy()
      })
    })

    it('should show error when submitting invalid email format', async () => {
      const { getByTestId, getByText } = render(
        <BasicAppContext>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.BCSCPhoto } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

      const emailInput = getByTestId('com.ariesbifold:id/email-input')
      act(() => {
        fireEvent.changeText(emailInput, 'invalidemail')
      })

      const continueButton = getByTestId(testIdWithKey('Continue'))
      act(() => {
        fireEvent.press(continueButton)
      })

      await waitFor(() => {
        expect(getByText('BCSC.EmailConfirmation.EmailError')).toBeTruthy()
      })
    })

    it('should show error when TLD contains digits', async () => {
      const { getByTestId, getByText } = render(
        <BasicAppContext>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.BCSCPhoto } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

      const emailInput = getByTestId('com.ariesbifold:id/email-input')
      act(() => {
        fireEvent.changeText(emailInput, 'user@host.com1')
      })

      const continueButton = getByTestId(testIdWithKey('Continue'))
      act(() => {
        fireEvent.press(continueButton)
      })

      await waitFor(() => {
        expect(getByText('BCSC.EmailConfirmation.EmailError')).toBeTruthy()
      })
    })

    it('should clear error when valid email is entered', async () => {
      mockCreateEmailVerification.mockResolvedValue({ email_address_id: 'test-id' })

      const { getByTestId, getByText, queryByText } = render(
        <BasicAppContext>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.BCSCPhoto } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

      // First submit with empty email to trigger error
      const continueButton = getByTestId(testIdWithKey('Continue'))
      act(() => {
        fireEvent.press(continueButton)
      })

      await waitFor(() => {
        expect(getByText('BCSC.EmailConfirmation.EmailError')).toBeTruthy()
      })

      // Enter valid email
      const emailInput = getByTestId('com.ariesbifold:id/email-input')
      act(() => {
        fireEvent.changeText(emailInput, 'test@example.com')
      })

      // Submit again with valid email
      act(() => {
        fireEvent.press(continueButton)
      })

      await waitFor(() => {
        expect(queryByText('BCSC.EmailConfirmation.EmailError')).toBeNull()
      })
    })
  })

  describe('Email submission', () => {
    it('should call API with email and navigate on success', async () => {
      mockCreateEmailVerification.mockResolvedValue({ email_address_id: 'test-id-123' })

      const { getByTestId } = render(
        <BasicAppContext>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.BCSCPhoto } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

      const emailInput = getByTestId('com.ariesbifold:id/email-input')
      act(() => {
        fireEvent.changeText(emailInput, 'test@example.com')
      })

      const continueButton = getByTestId(testIdWithKey('Continue'))
      act(() => {
        fireEvent.press(continueButton)
      })

      await waitFor(() => {
        expect(mockCreateEmailVerification).toHaveBeenCalledWith('test@example.com')
        expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.EmailConfirmation, {
          emailAddressId: 'test-id-123',
        })
      })
    })

    it('should update store with email on success', async () => {
      mockCreateEmailVerification.mockResolvedValue({ email_address_id: 'test-id' })

      const { getByTestId } = render(
        <BasicAppContext>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.BCSCPhoto } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

      const emailInput = getByTestId('com.ariesbifold:id/email-input')
      act(() => {
        fireEvent.changeText(emailInput, 'user@test.com')
      })

      const continueButton = getByTestId(testIdWithKey('Continue'))
      act(() => {
        fireEvent.press(continueButton)
      })

      await waitFor(() => {
        expect(mockNavigation.navigate).toHaveBeenCalled()
      })

      expect(mockUpdateUserSkippedEmailVerification).toHaveBeenCalledWith(false)
      expect(mockUpdateEmail).toHaveBeenCalledWith({ emailAddress: 'user@test.com', isEmailVerified: false })
    })

    it('should submit and persist the trimmed, lower-cased address', async () => {
      mockCreateEmailVerification.mockResolvedValue({ email_address_id: 'test-id' })

      const { getByTestId } = render(
        <BasicAppContext>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.BCSCPhoto } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

      const emailInput = getByTestId('com.ariesbifold:id/email-input')
      act(() => {
        fireEvent.changeText(emailInput, ' Jane.Doe+Tag@Some-Company.COM ')
      })

      const continueButton = getByTestId(testIdWithKey('Continue'))
      act(() => {
        fireEvent.press(continueButton)
      })

      await waitFor(() => {
        expect(mockCreateEmailVerification).toHaveBeenCalledWith('jane.doe+tag@some-company.com')
        expect(mockUpdateEmail).toHaveBeenCalledWith({
          emailAddress: 'jane.doe+tag@some-company.com',
          isEmailVerified: false,
        })
      })
    })

    it('should show error on API failure', async () => {
      mockCreateEmailVerification.mockRejectedValue(new Error('API Error'))

      const { getByTestId, getByText } = render(
        <BasicAppContext>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.BCSCPhoto } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

      const emailInput = getByTestId('com.ariesbifold:id/email-input')
      act(() => {
        fireEvent.changeText(emailInput, 'test@example.com')
      })

      const continueButton = getByTestId(testIdWithKey('Continue'))
      act(() => {
        fireEvent.press(continueButton)
      })

      await waitFor(() => {
        expect(getByText('BCSC.EmailConfirmation.ErrorTitle')).toBeTruthy()
      })
    })

    it('should stop loading after error', async () => {
      mockCreateEmailVerification.mockRejectedValue(new Error('API Error'))

      const { getByTestId, getByText } = render(
        <BasicAppContext>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.BCSCPhoto } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

      const emailInput = getByTestId('com.ariesbifold:id/email-input')
      act(() => {
        fireEvent.changeText(emailInput, 'test@example.com')
      })

      const continueButton = getByTestId(testIdWithKey('Continue'))
      act(() => {
        fireEvent.press(continueButton)
      })

      await waitFor(() => {
        expect(getByText('BCSC.EmailConfirmation.ErrorTitle')).toBeTruthy()
      })

      expect(continueButton.props.accessibilityState.disabled).toBe(false)
    })
  })

  describe('Skip functionality', () => {
    const onEmailStep: Partial<BCState> = {
      bcsc: { ...initialState.bcsc, accountSetupType: AccountSetupType.AddAccount },
      bcscSecure: {
        ...initialState.bcscSecure,
        cardProcess: BCSCCardProcess.BCSCPhoto,
        serial: '123456789',
        deviceCode: 'device-code',
      },
    }

    const renderScreen = () =>
      render(
        <BasicAppContext initialStateOverride={onEmailStep}>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.BCSCPhoto } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

    const pressSkip = (tree: ReturnType<typeof renderScreen>) => {
      act(() => {
        fireEvent.press(tree.getByTestId(testIdWithKey('SkipEmail')))
      })
      const [, , buttons] = (Alert.alert as jest.Mock).mock.calls[0]
      return { cancelButton: buttons[0], confirmButton: buttons[1] }
    }

    beforeEach(() => {
      mockNavigation.isFocused = jest.fn(() => true)
    })

    it('starts from a store whose next step is email entry', () => {
      expect(getResumeStepRoute({ ...initialState, ...onEmailStep } as BCState).name).toBe(BCSCScreens.EnterEmail)
    })

    it('should show alert when Skip button is pressed', () => {
      const { getByTestId } = render(
        <BasicAppContext>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.BCSCPhoto } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

      const skipButton = getByTestId(testIdWithKey('SkipEmail'))
      act(() => {
        fireEvent.press(skipButton)
      })

      expect(Alert.alert).toHaveBeenCalledWith(
        'BCSC.EnterEmail.EmailSkip',
        'BCSC.EnterEmail.EmailSkipMessage',
        expect.arrayContaining([
          expect.objectContaining({ text: 'BCSC.EnterEmail.EmailSkipButton' }),
          expect.objectContaining({ text: 'BCSC.EnterEmail.EmailSkipButton2' }),
        ])
      )
    })

    it('should not save or navigate when alert is cancelled', () => {
      const { cancelButton } = pressSkip(renderScreen())

      expect(cancelButton.onPress).toBeUndefined()
      expect(mockUpdateEmail).not.toHaveBeenCalled()
      expect(mockUpdateUserSkippedEmailVerification).not.toHaveBeenCalled()
      expect(mockNavigation.dispatch).not.toHaveBeenCalled()
      expect(mockNavigation.goBack).not.toHaveBeenCalled()
    })

    it('should save the skip and reset to the next step when skip is confirmed', async () => {
      const { confirmButton } = pressSkip(renderScreen())

      await act(async () => {
        await confirmButton.onPress()
      })

      expect(mockUpdateEmail).toHaveBeenCalledWith({ emailAddress: BCSC_EMAIL_NOT_PROVIDED, isEmailVerified: true })
      expect(mockUpdateUserSkippedEmailVerification).toHaveBeenCalledWith(true)
      expect(mockNavigation.dispatch).toHaveBeenCalledWith(
        CommonActions.reset({ index: 0, routes: [{ name: BCSCScreens.VerificationMethodSelection }] })
      )
      expect(mockNavigation.goBack).not.toHaveBeenCalled()
    })

    it('should save the skip but not navigate when the screen lost focus during the save', async () => {
      let finishSave: () => void = () => {}
      mockUpdateUserSkippedEmailVerification.mockImplementationOnce(
        () => new Promise<void>((resolve) => (finishSave = resolve))
      )
      const { confirmButton } = pressSkip(renderScreen())

      const pending = confirmButton.onPress()
      await waitFor(() => expect(mockUpdateUserSkippedEmailVerification).toHaveBeenCalled())
      mockNavigation.isFocused.mockReturnValue(false)
      await act(async () => {
        finishSave()
        await pending
      })

      expect(mockUpdateEmail).toHaveBeenCalledWith({ emailAddress: BCSC_EMAIL_NOT_PROVIDED, isEmailVerified: true })
      expect(mockUpdateUserSkippedEmailVerification).toHaveBeenCalledWith(true)
      expect(mockNavigation.dispatch).not.toHaveBeenCalled()
    })
  })

  describe('focus and scroll on invalid submit', () => {
    it('jumps to and focuses the email field when the email is invalid', async () => {
      const scrollToSpy = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(jest.fn())
      const focusSpy = jest.spyOn(TextInput.prototype, 'focus')
      const tree = render(
        <BasicAppContext>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.BCSCPhoto } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

      fireEvent(tree.getByTestId('com.ariesbifold:id/email-input'), 'layout', { nativeEvent: { layout: { y: 60 } } })
      await act(async () => {
        fireEvent.press(tree.getByTestId(testIdWithKey('Continue')))
      })

      expect(scrollToSpy).toHaveBeenCalledWith({ y: 60, animated: false })
      expect(focusSpy.mock.instances.map((i: any) => i.props.testID)).toEqual(['com.ariesbifold:id/email-input'])
    })

    it('does not focus the email field when the API error was already handled', async () => {
      const handledError = new AppError('session expired', ErrorRegistry.ACCOUNT_NOT_REGISTERED, { track: false })
      handledError.handled = true
      mockCreateEmailVerification.mockRejectedValue(handledError)
      const focusSpy = jest.spyOn(TextInput.prototype, 'focus')
      const tree = render(
        <BasicAppContext>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.BCSCPhoto } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

      fireEvent.changeText(tree.getByTestId('com.ariesbifold:id/email-input'), 'test@example.com')
      await act(async () => {
        fireEvent.press(tree.getByTestId(testIdWithKey('Continue')))
      })

      expect(mockCreateEmailVerification).toHaveBeenCalled()
      expect(focusSpy).not.toHaveBeenCalled()
    })

    it('shows the wait under the email field and disables Continue until it ends when rate limited', async () => {
      jest.setSystemTime(new Date('2026-01-01T00:00:00.000Z'))
      const rateLimited = new AppError(
        'rate limited',
        { category: ErrorCategory.NETWORK, appEvent: AppEventCode.ERR_212_RETRY_LATER, statusCode: 2109 },
        {
          cause: new AxiosError('failed', 'ERR_BAD_RESPONSE', undefined, undefined, {
            status: 429,
            headers: { 'retry-after': '60' },
          } as any),
          track: false,
        }
      )
      rateLimited.handled = true
      mockCreateEmailVerification.mockRejectedValue(rateLimited)
      const tree = render(
        <BasicAppContext>
          <ErrorAlertProvider>
            <EnterEmailScreen
              navigation={mockNavigation}
              route={{ params: { cardProcess: BCSCCardProcess.BCSCPhoto } }}
            />
          </ErrorAlertProvider>
        </BasicAppContext>
      )

      fireEvent.changeText(tree.getByTestId('com.ariesbifold:id/email-input'), 'test@example.com')
      await act(async () => {
        fireEvent.press(tree.getByTestId(testIdWithKey('Continue')))
      })

      expect(tree.getByText('BCSC.EmailConfirmation.RateLimited')).toBeTruthy()
      expect(tree.queryByText('BCSC.EmailConfirmation.ErrorTitle')).toBeNull()
      expect(tree.getByTestId(testIdWithKey('Continue'))).toBeDisabled()

      act(() => {
        jest.advanceTimersByTime(60_000)
      })

      expect(tree.queryByText('BCSC.EmailConfirmation.RateLimited')).toBeNull()
      expect(tree.getByTestId(testIdWithKey('Continue'))).toBeEnabled()
    })
  })
})
