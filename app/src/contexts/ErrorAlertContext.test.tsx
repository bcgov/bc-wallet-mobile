import { act, renderHook } from '@testing-library/react-native'
import React from 'react'
import { AppError } from '../errors/appError'
import { ErrorCategory } from '../errors/errorRegistry'
import { AppEventCode } from '../events/appEventCode'
import { Analytics } from '../utils/analytics/analytics-singleton'
import { appLogger } from '../utils/logger'
import { ErrorAlertProvider, useErrorAlert } from './ErrorAlertContext'

jest.mock('@/contexts/NavigationContainerContext', () => ({
  navigationRef: { isReady: () => false, getCurrentRoute: () => undefined },
}))

const mockBCSCAlertModal = jest.fn()
jest.mock('@/errors/components/AlertModal', () => ({
  BCSCAlertModal: (props: any) => mockBCSCAlertModal(props),
}))

jest.mock('react-native', () => ({
  Alert: {
    alert: jest.fn(),
  },
  Modal: 'Modal',
  StyleSheet: {
    create: jest.fn((styles) => styles),
  },
  Platform: {
    OS: 'ios',
    select: jest.fn((obj) => obj.ios ?? obj.default),
  },
}))

// The real hook imports the store module, which needs the native config this test's react-native mock leaves out
jest.mock('@/bcsc-theme/state/app-install/useAppInstall', () => ({
  useAppInstall: () => ({
    installId: 'test-install-id',
    buildHistory: [
      { version: '4.0.0', build: '100' },
      { version: '3.9.0', build: '90' },
    ],
  }),
}))

jest.mock('@/bcsc-theme/state/developer-settings/useDeveloperSettings', () => ({
  useDeveloperSettings: () => ({ remoteLoggingSessionId: 123 }),
}))

jest.mock('@bifold/core', () => ({
  testIdWithKey: (key: string) => `com.aries.bifold:id/${key}`,
  useTheme: () => ({
    ColorPalette: {
      grayscale: {
        black: '#000000',
        darkGrey: '#313132',
        mediumGrey: '#606060',
        lightGrey: '#D3D3D3',
        white: '#FFFFFF',
      },
      brand: {
        primary: '#003366',
        primaryDisabled: '#757575',
        modalPrimary: '#FCBA19',
        link: '#1A5A96',
        text: '#01264C',
      },
      semantic: { success: '#2E8540' },
      notification: { popupOverlay: 'rgba(0, 0, 0, 0.5)' },
    },
  }),
}))

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}))

jest.mock('i18next', () => ({
  t: (key: string) => key,
}))

jest.mock('../utils/analytics/analytics-singleton', () => ({
  Analytics: {
    trackErrorEvent: jest.fn(),
    trackAlertDisplayEvent: jest.fn(),
    trackAlertActionEvent: jest.fn(),
  },
}))

jest.mock('../utils/logger', () => ({
  appLogger: {
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}))

jest.mock('react-native-device-info', () => ({
  getVersion: () => '1.0.0',
  getBuildNumber: () => '42',
}))

jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon')

describe('ErrorAlertContext', () => {
  const wrapper = ({ children }: { children: React.ReactNode }) => <ErrorAlertProvider>{children}</ErrorAlertProvider>

  describe('useErrorAlert hook', () => {
    it('should throw error when used outside ErrorAlertProvider', () => {
      expect(() => renderHook(() => useErrorAlert())).toThrow('useErrorAlert must be used within an ErrorAlertProvider')
    })
  })

  describe('emitErrorModal()', () => {
    it('should track alert display event in analytics', () => {
      const { result } = renderHook(() => useErrorAlert(), { wrapper })
      const appError = new AppError(
        'Something went wrong',
        {
          category: ErrorCategory.GENERAL,
          appEvent: AppEventCode.GENERAL,
          statusCode: 2800,
        },
        { track: false }
      )

      act(() => {
        result.current.emitErrorModal('Error Title', 'Error Description', appError)
      })

      expect(Analytics.trackAlertDisplayEvent).toHaveBeenCalledWith(AppEventCode.GENERAL)
    })

    it('should track error event via appError.track()', () => {
      const { result } = renderHook(() => useErrorAlert(), { wrapper })
      const appError = new AppError(
        'Something went wrong',
        {
          category: ErrorCategory.GENERAL,
          appEvent: AppEventCode.GENERAL,
          statusCode: 2800,
        },
        { track: false }
      )
      const trackSpy = jest.spyOn(appError, 'track')

      act(() => {
        result.current.emitErrorModal('Error Title', 'Error Description', appError)
      })

      expect(trackSpy).toHaveBeenCalled()
    })

    it('should log error details via appLogger.error', () => {
      const { result } = renderHook(() => useErrorAlert(), { wrapper })
      const appError = new AppError(
        'Something went wrong',
        {
          category: ErrorCategory.GENERAL,
          appEvent: AppEventCode.GENERAL,
          statusCode: 2800,
        },
        { track: false }
      )

      act(() => {
        result.current.emitErrorModal('Error Title', 'Error Description', appError)
      })

      expect(appLogger.error).toHaveBeenCalledWith(
        expect.stringContaining(`[${appError.code}]`),
        expect.objectContaining({
          title: 'Error Title',
          description: 'Error Description',
          name: 'AppError',
          message: 'Something went wrong',
        })
      )
    })

    it('should set error modal payload with correct fields', () => {
      const { result } = renderHook(() => useErrorAlert(), { wrapper })
      const cause = new Error('root cause')
      const appError = new AppError(
        'Something went wrong',
        {
          category: ErrorCategory.NETWORK,
          appEvent: AppEventCode.NO_INTERNET,
          statusCode: 2100,
        },
        { track: false, cause }
      )

      act(() => {
        result.current.emitErrorModal('No Internet', 'Check your connection', appError)
      })

      expect(mockBCSCAlertModal).toHaveBeenLastCalledWith(
        expect.objectContaining({
          payload: expect.objectContaining({
            kind: 'error',
            title: 'No Internet',
            description: 'Check your connection',
            // The whole AppError rides along so the modal can derive message/code itself
            error: appError,
            // Pins the hook -> payload hop: emitErrorModal must read the install id from useAppInstall, not drop it.
            installId: 'test-install-id',
            // Same hop for the build history, so modal reports can tell an update from a fresh install
            buildHistory: '4.0.0+100 < 3.9.0+90',
            sessionId: 123,
          }),
          errorKey: 1,
        })
      )
    })

    it('should increment errorKey on each call for re-render', () => {
      const { result } = renderHook(() => useErrorAlert(), { wrapper })
      const appError = new AppError(
        'Error',
        {
          category: ErrorCategory.GENERAL,
          appEvent: AppEventCode.GENERAL,
          statusCode: 2800,
        },
        { track: false }
      )

      act(() => {
        result.current.emitErrorModal('Title 1', 'Desc 1', appError)
      })

      expect(mockBCSCAlertModal).toHaveBeenLastCalledWith(expect.objectContaining({ errorKey: 1 }))

      act(() => {
        result.current.emitErrorModal('Title 2', 'Desc 2', appError)
      })

      // A repeated error must bump the key, otherwise the modal never re-opens.
      expect(mockBCSCAlertModal).toHaveBeenLastCalledWith(expect.objectContaining({ errorKey: 2 }))
    })
  })

  describe('emitAlert()', () => {
    it('should show the alert with a default OK action and track it', () => {
      const { result } = renderHook(() => useErrorAlert(), { wrapper })

      act(() => {
        result.current.emitAlert('Alert Title', 'Alert Description', { event: AppEventCode.GENERAL })
      })

      expect(mockBCSCAlertModal).toHaveBeenLastCalledWith(
        expect.objectContaining({
          payload: {
            kind: 'alert',
            title: 'Alert Title',
            description: 'Alert Description',
            actions: [expect.objectContaining({ text: 'Global.Okay' })],
            event: AppEventCode.GENERAL,
          },
        })
      )
      expect(Analytics.trackAlertDisplayEvent).toHaveBeenCalledWith(AppEventCode.GENERAL)
    })

    it('should pass the caller actions through unchanged', () => {
      const { result } = renderHook(() => useErrorAlert(), { wrapper })
      const actions = [
        { text: 'Cancel', style: 'cancel' as const },
        { text: 'Delete', style: 'destructive' as const, onPress: jest.fn() },
      ]

      act(() => {
        result.current.emitAlert('Alert Title', 'Alert Description', { actions })
      })

      expect(mockBCSCAlertModal).toHaveBeenLastCalledWith(
        expect.objectContaining({ payload: expect.objectContaining({ actions }) })
      )
    })

    it('should show the error first and the alert once the error is dismissed', () => {
      const { result } = renderHook(() => useErrorAlert(), { wrapper })
      const appError = new AppError(
        'Error',
        {
          category: ErrorCategory.GENERAL,
          appEvent: AppEventCode.GENERAL,
          statusCode: 2800,
        },
        { track: false }
      )

      act(() => {
        result.current.emitErrorModal('Error Title', 'Error Description', appError)
        result.current.emitAlert('Alert Title', 'Alert Description')
      })

      expect(mockBCSCAlertModal).toHaveBeenLastCalledWith(
        expect.objectContaining({ payload: expect.objectContaining({ kind: 'error', title: 'Error Title' }) })
      )

      act(() => {
        mockBCSCAlertModal.mock.calls.at(-1)![0].onDismiss()
      })

      expect(mockBCSCAlertModal).toHaveBeenLastCalledWith(
        expect.objectContaining({ payload: expect.objectContaining({ kind: 'alert', title: 'Alert Title' }) })
      )
    })

    it('should clear the alert when it is dismissed', () => {
      const { result } = renderHook(() => useErrorAlert(), { wrapper })

      act(() => {
        result.current.emitAlert('Alert Title', 'Alert Description')
      })
      act(() => {
        mockBCSCAlertModal.mock.calls.at(-1)![0].onDismiss()
      })

      expect(mockBCSCAlertModal).toHaveBeenLastCalledWith(expect.objectContaining({ payload: null }))
    })
  })

  describe('isAlertVisible', () => {
    it('should stay true from the alert until a button dismisses it, across a replacement alert', () => {
      const { result } = renderHook(() => useErrorAlert(), { wrapper })
      expect(result.current.isAlertVisible).toBe(false)

      act(() => {
        result.current.emitAlert('First', 'Description')
      })
      expect(result.current.isAlertVisible).toBe(true)

      act(() => {
        result.current.emitAlert('Second', 'Description')
      })
      expect(result.current.isAlertVisible).toBe(true)

      act(() => {
        mockBCSCAlertModal.mock.calls.at(-1)![0].onDismiss()
      })
      expect(result.current.isAlertVisible).toBe(false)
    })
  })

  describe('emitErrorModal() options', () => {
    const appError = new AppError(
      'Account transfer unavailable',
      { category: ErrorCategory.VERIFICATION, appEvent: AppEventCode.ACCOUNT_TRANSFER_UNAVAILABLE, statusCode: 2415 },
      { track: false }
    )

    it('should enable details by default', () => {
      const { result } = renderHook(() => useErrorAlert(), { wrapper })

      act(() => {
        result.current.emitErrorModal('Title', 'Description', appError)
      })

      expect(mockBCSCAlertModal).toHaveBeenLastCalledWith(
        expect.objectContaining({
          payload: expect.objectContaining({ enableDetails: true, descriptionLink: undefined }),
        })
      )
    })

    it('should pass enableDetails and descriptionLink through to the modal', () => {
      const { result } = renderHook(() => useErrorAlert(), { wrapper })
      const descriptionLink = { text: 'contact us.', onPress: jest.fn() }

      act(() => {
        result.current.emitErrorModal('Title', 'Description', appError, { enableDetails: false, descriptionLink })
      })

      expect(mockBCSCAlertModal).toHaveBeenLastCalledWith(
        expect.objectContaining({
          payload: expect.objectContaining({ enableDetails: false, descriptionLink }),
        })
      )
    })
  })
})
