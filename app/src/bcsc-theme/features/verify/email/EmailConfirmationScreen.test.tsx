import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import { AppError, ErrorCategory } from '@/errors'
import { AppEventCode } from '@/events/appEventCode'
import { testIdWithKey } from '@bifold/core'
import { useNavigation } from '@mocks/custom/@react-navigation/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { CommonActions } from '@react-navigation/native'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { AxiosError } from 'axios'
import React from 'react'
import { Alert, Linking, Platform } from 'react-native'
import EmailConfirmationScreen from './EmailConfirmationScreen'

const mockSendEmailVerificationCode = jest.fn()
const mockCreateEmailVerification = jest.fn()

jest.mock('@/bcsc-theme/api/hooks/useApi', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    evidence: {
      sendEmailVerificationCode: mockSendEmailVerificationCode,
      createEmailVerification: mockCreateEmailVerification,
    },
  })),
}))

const mockUpdateEmail = jest.fn().mockResolvedValue(undefined)

// Reads come from the seeded store; only the write is stubbed
jest.mock('@/bcsc-theme/state/account-flags/useAccountFlags', () => {
  const actual = jest.requireActual('@/bcsc-theme/state/account-flags/useAccountFlags')
  return { useAccountFlags: () => ({ ...actual.useAccountFlags(), updateEmail: mockUpdateEmail }) }
})

const rateLimitedError = (retryAfterSeconds: string) =>
  new AppError(
    'rate limited',
    { category: ErrorCategory.NETWORK, appEvent: AppEventCode.ERR_212_RETRY_LATER, statusCode: 2109 },
    {
      cause: new AxiosError('failed', 'ERR_BAD_RESPONSE', undefined, undefined, {
        status: 429,
        headers: { 'retry-after': retryAfterSeconds },
      } as any),
      track: false,
    }
  )

describe('EmailConfirmation', () => {
  let mockNavigation: any
  const route = { params: { emailAddressId: 'test-email-id' } }

  beforeEach(() => {
    mockNavigation = useNavigation()
    jest.clearAllMocks()
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  const renderScreen = (initialStateOverride = {}) =>
    render(
      <BasicAppContext initialStateOverride={initialStateOverride}>
        <EmailConfirmationScreen navigation={mockNavigation as never} route={route as never} />
      </BasicAppContext>
    )

  describe('Rendering', () => {
    test('renders correctly', () => {
      const tree = renderScreen()
      expect(tree).toMatchSnapshot()
    })
  })

  describe('Submission', () => {
    test('keeps Continue disabled until all six digits are entered', () => {
      renderScreen()
      const codeInput = screen.getByTestId(testIdWithKey('EmailConfirmationCodeInput'))
      const continueButton = () => screen.getByTestId(testIdWithKey('Continue'))

      expect(continueButton()).toBeDisabled()
      fireEvent.changeText(codeInput, '12345')
      expect(continueButton()).toBeDisabled()
      fireEvent.changeText(codeInput, '123456')
      expect(continueButton()).toBeEnabled()
    })

    test('submits valid 6-digit code', async () => {
      mockSendEmailVerificationCode.mockResolvedValue(undefined)
      renderScreen()

      const codeInput = screen.getByTestId(testIdWithKey('EmailConfirmationCodeInput'))
      fireEvent.changeText(codeInput, '123456')
      fireEvent.press(screen.getByTestId(testIdWithKey('Continue')))

      await waitFor(() => {
        expect(mockSendEmailVerificationCode).toHaveBeenCalledWith('123456', 'test-email-id')
      })
    })

    test('saves the email as verified after successful verification', async () => {
      mockSendEmailVerificationCode.mockResolvedValue(undefined)
      renderScreen({
        bcscSecure: { emailAddress: 'test@example.com' },
      })

      const codeInput = screen.getByTestId(testIdWithKey('EmailConfirmationCodeInput'))
      fireEvent.changeText(codeInput, '123456')
      fireEvent.press(screen.getByTestId(testIdWithKey('Continue')))

      await waitFor(() => {
        expect(mockUpdateEmail).toHaveBeenCalledWith({
          emailAddress: 'test@example.com',
          isEmailVerified: true,
        })
      })
    })

    test('navigates to EmailVerified on success', async () => {
      mockSendEmailVerificationCode.mockResolvedValue(undefined)
      renderScreen()

      const codeInput = screen.getByTestId(testIdWithKey('EmailConfirmationCodeInput'))
      fireEvent.changeText(codeInput, '123456')
      fireEvent.press(screen.getByTestId(testIdWithKey('Continue')))

      await waitFor(() => {
        expect(mockNavigation.dispatch).toHaveBeenCalled()
        expect(CommonActions.reset).toHaveBeenCalledWith({
          index: 0,
          routes: [{ name: BCSCScreens.EmailVerified }],
        })
      })
    })

    test('shows the mismatch inline, without a popup, when the code does not match', async () => {
      const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
      mockSendEmailVerificationCode.mockRejectedValue(new Error('Not Found', { cause: { status: 404 } }))
      renderScreen()

      const codeInput = screen.getByTestId(testIdWithKey('EmailConfirmationCodeInput'))
      fireEvent.changeText(codeInput, '123456')
      fireEvent.press(screen.getByTestId(testIdWithKey('Continue')))

      await waitFor(() => {
        expect(screen.getByTestId(testIdWithKey('EmailConfirmationCodeInput-subtext'))).toHaveTextContent(
          'BCSC.EmailConfirmation.CodeDoesNotMatch'
        )
      })
      expect(alertSpy).not.toHaveBeenCalled()
      expect(codeInput).toHaveProp('value', '')
      expect(screen.getByTestId(testIdWithKey('Continue'))).toBeDisabled()

      alertSpy.mockRestore()
    })
  })

  describe('Resend Code', () => {
    test('replaces the resend link with the code-sent message after a resend', async () => {
      mockCreateEmailVerification.mockResolvedValue({ email_address_id: 'new-email-id' })
      renderScreen({
        bcscSecure: { emailAddress: 'test@example.com' },
      })

      await act(async () => {
        fireEvent.press(screen.getByTestId(testIdWithKey('ResendCodeLink')))
      })

      expect(mockCreateEmailVerification).toHaveBeenCalledWith('test@example.com')
      expect(screen.getByTestId(testIdWithKey('EmailCodeResentMessage'))).toHaveTextContent(
        'BCSC.EmailConfirmation.NewCodeSent'
      )
      expect(screen.queryByTestId(testIdWithKey('ResendCodeLink'))).toBeNull()
    })

    test('brings the resend link back when the next code is rejected', async () => {
      mockCreateEmailVerification.mockResolvedValue({ email_address_id: 'new-email-id' })
      mockSendEmailVerificationCode.mockRejectedValue(new Error('Not Found', { cause: { status: 404 } }))
      renderScreen({
        bcscSecure: { emailAddress: 'test@example.com' },
      })

      await act(async () => {
        fireEvent.press(screen.getByTestId(testIdWithKey('ResendCodeLink')))
      })
      fireEvent.changeText(screen.getByTestId(testIdWithKey('EmailConfirmationCodeInput')), '123456')
      await act(async () => {
        fireEvent.press(screen.getByTestId(testIdWithKey('Continue')))
      })

      expect(screen.queryByTestId(testIdWithKey('EmailCodeResentMessage'))).toBeNull()
      expect(screen.getByTestId(testIdWithKey('ResendCodeLink'))).toBeTruthy()
    })

    test('shows error when resend fails', async () => {
      mockCreateEmailVerification.mockRejectedValue(new Error('API Error'))
      renderScreen({
        bcscSecure: { emailAddress: 'test@example.com' },
      })

      fireEvent.press(screen.getByTestId(testIdWithKey('ResendCodeLink')))

      await waitFor(() => {
        expect(screen.getByText('BCSC.EmailConfirmation.ErrorResendingCode')).toBeTruthy()
      })
    })

    test('uses new email address ID after resending', async () => {
      mockCreateEmailVerification.mockResolvedValue({ email_address_id: 'new-email-id' })
      mockSendEmailVerificationCode.mockResolvedValue(undefined)
      renderScreen({
        bcscSecure: { emailAddress: 'test@example.com' },
      })

      fireEvent.press(screen.getByTestId(testIdWithKey('ResendCodeLink')))

      await waitFor(() => {
        expect(mockCreateEmailVerification).toHaveBeenCalled()
      })

      const codeInput = screen.getByTestId(testIdWithKey('EmailConfirmationCodeInput'))
      fireEvent.changeText(codeInput, '654321')
      fireEvent.press(screen.getByTestId(testIdWithKey('Continue')))

      await waitFor(() => {
        expect(mockSendEmailVerificationCode).toHaveBeenCalledWith('654321', 'new-email-id')
      })
    })
  })

  describe('Rate limited', () => {
    const START = new Date('2026-01-01T00:00:00.000Z')

    const submitCode = async () => {
      fireEvent.changeText(screen.getByTestId(testIdWithKey('EmailConfirmationCodeInput')), '123456')
      await act(async () => {
        fireEvent.press(screen.getByTestId(testIdWithKey('Continue')))
      })
    }

    beforeEach(() => {
      jest.setSystemTime(START)
    })

    test.each([
      ['submitting a code', submitCode],
      [
        'resending the code',
        async () => {
          await act(async () => {
            fireEvent.press(screen.getByTestId(testIdWithKey('ResendCodeLink')))
          })
        },
      ],
    ])('replaces resend with the wait after %s but still accepts a code', async (_label, trigger) => {
      mockSendEmailVerificationCode.mockRejectedValue(rateLimitedError('600'))
      mockCreateEmailVerification.mockRejectedValue(rateLimitedError('600'))
      renderScreen({ bcscSecure: { emailAddress: 'test@example.com' } })

      await trigger()

      expect(screen.getByTestId(testIdWithKey('EmailRateLimitedMessage'))).toHaveTextContent(
        'BCSC.EmailConfirmation.RateLimited'
      )
      expect(screen.queryByTestId(testIdWithKey('ResendCodeLink'))).toBeNull()
      expect(screen.queryByTestId(testIdWithKey('EmailConfirmationCodeInput-subtext'))).toBeNull()

      const submitsBefore = mockSendEmailVerificationCode.mock.calls.length
      mockSendEmailVerificationCode.mockResolvedValue(undefined)
      await submitCode()
      expect(mockSendEmailVerificationCode).toHaveBeenCalledTimes(submitsBefore + 1)
    })

    test('restores resend when the wait ends', async () => {
      mockSendEmailVerificationCode.mockRejectedValueOnce(rateLimitedError('60')).mockResolvedValue(undefined)
      renderScreen()

      await submitCode()
      expect(screen.getByTestId(testIdWithKey('EmailRateLimitedMessage'))).toBeTruthy()

      act(() => {
        jest.advanceTimersByTime(60_000)
      })

      expect(screen.queryByTestId(testIdWithKey('EmailRateLimitedMessage'))).toBeNull()
      expect(screen.getByTestId(testIdWithKey('ResendCodeLink'))).toBeTruthy()
    })

    test('shows the generic error for a 429 without a usable Retry-After', async () => {
      mockSendEmailVerificationCode.mockRejectedValue(rateLimitedError('soon'))
      renderScreen()

      await submitCode()

      expect(screen.queryByTestId(testIdWithKey('EmailRateLimitedMessage'))).toBeNull()
      expect(screen.getByText('BCSC.EmailConfirmation.ErrorTitle')).toBeTruthy()
    })
  })

  describe('Go to my email', () => {
    test('opens the device email app when pressed', async () => {
      const openURLSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never)
      const expectedUrl = Platform.OS === 'ios' ? 'message://' : 'mailto:'
      renderScreen()

      fireEvent.press(screen.getByTestId(testIdWithKey('GoToMyEmailLink')))

      await waitFor(() => {
        expect(openURLSpy).toHaveBeenCalledWith(expectedUrl)
      })

      openURLSpy.mockRestore()
    })
  })
})
