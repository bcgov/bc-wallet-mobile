import { tokenToCredentialMetadata } from '@/bcsc-theme/contexts/BCSCIdTokenContext'
import { BCSCModals } from '@/bcsc-theme/types/navigators'
import { BCSCEvent, BCSCReason, IdToken } from '@/bcsc-theme/utils/id-token'
import { AppEventCode } from '@/events/appEventCode'
import { EventReasonAlertsSystemCheck } from '@/services/system-checks/EventReasonAlertsSystemCheck'
import { SystemCheckNavigation, SystemCheckUtils } from '@/services/system-checks/system-checks'

describe('EventReasonAlertsSystemCheck', () => {
  let mockUtils: SystemCheckUtils
  let mockNavigation: SystemCheckNavigation
  let emitAlert: jest.Mock
  let replaceCredentialMetadataIfUnchanged: jest.Mock

  const createMockIdToken = (overrides?: Partial<IdToken>): IdToken => ({
    sub: 'test-sub',
    aud: 'test-aud',
    iss: 'test-iss',
    exp: 1234567890,
    iat: '1234567890',
    jti: 'test-jti',
    family_name: 'Test',
    given_name: 'User',
    bcsc_card_type: 'Combined' as any,
    bcsc_event: BCSCEvent.Authorization,
    bcsc_reason: BCSCReason.ApprovedByAgent,
    bcsc_status_date: 1234567890,
    acr: 0,
    bcsc_devices_count: 1,
    bcsc_max_devices: 5,
    hasActivePersonCredential: true,
    bcsc_account_type: 'BC Services Card with photo' as any,
    ...overrides,
  })

  beforeEach(() => {
    jest.resetAllMocks()

    emitAlert = jest.fn()
    replaceCredentialMetadataIfUnchanged = jest.fn()

    mockUtils = {
      dispatch: jest.fn(),
      translation: jest.fn((key: string) => key) as any,
      logger: {
        error: jest.fn(),
        warn: jest.fn(),
      } as any,
    }

    mockNavigation = {
      getState: jest.fn().mockReturnValue({
        routes: [{ name: 'Home' }],
        index: 0,
      }),
      navigate: jest.fn(),
      canGoBack: jest.fn().mockReturnValue(false),
      goBack: jest.fn(),
    } as any
  })

  describe('runCheck', () => {
    it('should return false when the event is Cancel and reason is Cancel', async () => {
      const mockIdToken = createMockIdToken({
        bcsc_event: BCSCEvent.Cancel,
        bcsc_reason: BCSCReason.Cancel,
      })
      const getIdToken = jest.fn().mockResolvedValue(mockIdToken)
      const check = new EventReasonAlertsSystemCheck(
        getIdToken,
        emitAlert,
        undefined,
        replaceCredentialMetadataIfUnchanged,
        mockUtils,
        mockNavigation
      )

      const result = await check.runCheck()

      expect(result).toBe(false)
    })

    it('should return false when the event is Cancel and reason is CanceledByAgent', async () => {
      const mockIdToken = createMockIdToken({
        bcsc_event: BCSCEvent.Cancel,
        bcsc_reason: BCSCReason.CanceledByAgent,
      })
      const getIdToken = jest.fn().mockResolvedValue(mockIdToken)
      const check = new EventReasonAlertsSystemCheck(
        getIdToken,
        emitAlert,
        undefined,
        replaceCredentialMetadataIfUnchanged,
        mockUtils,
        mockNavigation
      )

      const result = await check.runCheck()

      expect(result).toBe(false)
    })

    it('should return false when the event is Cancel and reason is CanceledByUser', async () => {
      const mockIdToken = createMockIdToken({
        bcsc_event: BCSCEvent.Cancel,
        bcsc_reason: BCSCReason.CanceledByUser,
      })
      const getIdToken = jest.fn().mockResolvedValue(mockIdToken)
      const check = new EventReasonAlertsSystemCheck(
        getIdToken,
        emitAlert,
        undefined,
        replaceCredentialMetadataIfUnchanged,
        mockUtils,
        mockNavigation
      )

      const result = await check.runCheck()

      expect(result).toBe(false)
    })

    it('should return false when the event is Cancel and reason is CanceledByAdditionalCard', async () => {
      const mockIdToken = createMockIdToken({
        bcsc_event: BCSCEvent.Cancel,
        bcsc_reason: BCSCReason.CanceledByAdditionalCard,
      })
      const getIdToken = jest.fn().mockResolvedValue(mockIdToken)
      const check = new EventReasonAlertsSystemCheck(
        getIdToken,
        emitAlert,
        undefined,
        replaceCredentialMetadataIfUnchanged,
        mockUtils,
        mockNavigation
      )

      const result = await check.runCheck()

      expect(result).toBe(false)
    })

    it('should return false when the reason is Renew and the metadata is different', async () => {
      const mockIdToken = createMockIdToken({
        bcsc_event: BCSCEvent.Renewal,
        bcsc_reason: BCSCReason.Renew,
      })
      const getIdToken = jest.fn().mockResolvedValue(mockIdToken)
      const check = new EventReasonAlertsSystemCheck(
        getIdToken,
        emitAlert,
        undefined,
        replaceCredentialMetadataIfUnchanged,
        mockUtils,
        mockNavigation
      )

      const result = await check.runCheck()

      expect(result).toBe(false)
    })

    it('should return true when the reason is Renew and the metadata is the same', async () => {
      const mockIdToken = createMockIdToken({
        bcsc_event: BCSCEvent.Renewal,
        bcsc_reason: BCSCReason.Renew,
      })

      const metadata = tokenToCredentialMetadata(mockIdToken)

      const getIdToken = jest.fn().mockResolvedValue(mockIdToken)
      const check = new EventReasonAlertsSystemCheck(
        getIdToken,
        emitAlert,
        metadata,
        replaceCredentialMetadataIfUnchanged,
        mockUtils,
        mockNavigation
      )

      const result = await check.runCheck()

      expect(result).toBe(true)
    })

    it('should return false when the reason is Replace and the metadata is different', async () => {
      const mockIdToken = createMockIdToken({
        bcsc_event: BCSCEvent.Replace,
        bcsc_reason: BCSCReason.Replace,
      })
      const getIdToken = jest.fn().mockResolvedValue(mockIdToken)
      const check = new EventReasonAlertsSystemCheck(
        getIdToken,
        emitAlert,
        undefined,
        replaceCredentialMetadataIfUnchanged,
        mockUtils,
        mockNavigation
      )

      const result = await check.runCheck()

      expect(result).toBe(false)
    })
    it('should return true when the reason is Replace and the metadata is the same', async () => {
      const mockIdToken = createMockIdToken({
        bcsc_event: BCSCEvent.Replace,
        bcsc_reason: BCSCReason.Replace,
      })

      const metadata = tokenToCredentialMetadata(mockIdToken)

      const getIdToken = jest.fn().mockResolvedValue(mockIdToken)
      const check = new EventReasonAlertsSystemCheck(
        getIdToken,
        emitAlert,
        metadata,
        replaceCredentialMetadataIfUnchanged,
        mockUtils,
        mockNavigation
      )

      const result = await check.runCheck()

      expect(result).toBe(true)
    })
  })

  describe('onSuccess', () => {
    const expireToken = () =>
      createMockIdToken({ bcsc_event: BCSCEvent.Expire, bcsc_reason: BCSCReason.ExpiredBySystem })

    const runSuccessfulCheck = async (token: IdToken, saved: ReturnType<typeof tokenToCredentialMetadata>) => {
      const check = new EventReasonAlertsSystemCheck(
        jest.fn().mockResolvedValue(token),
        emitAlert,
        saved,
        replaceCredentialMetadataIfUnchanged,
        mockUtils,
        mockNavigation
      )
      await expect(check.runCheck()).resolves.toBe(true)
      check.onSuccess()
    }

    it('saves the event silently on an existing install whose saved details have none', async () => {
      const token = expireToken()
      const savedBeforeTheEventWasKept = { ...tokenToCredentialMetadata(token), bcscEvent: undefined }

      await runSuccessfulCheck(token, savedBeforeTheEventWasKept)

      expect(replaceCredentialMetadataIfUnchanged).toHaveBeenCalledTimes(1)
      // Guarded on the details this check compared against, so a reset or a newer check in between wins
      expect(replaceCredentialMetadataIfUnchanged).toHaveBeenCalledWith(
        savedBeforeTheEventWasKept,
        tokenToCredentialMetadata(token)
      )
      expect(emitAlert).not.toHaveBeenCalled()
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
    })

    it('saves an event-only change silently, even for an event that alerts when the details change', async () => {
      const saved = tokenToCredentialMetadata(
        createMockIdToken({ bcsc_event: BCSCEvent.Authorization, bcsc_reason: BCSCReason.Renew })
      )
      const token = createMockIdToken({ bcsc_event: BCSCEvent.Renewal, bcsc_reason: BCSCReason.Renew })

      await runSuccessfulCheck(token, saved)

      expect(replaceCredentialMetadataIfUnchanged).toHaveBeenCalledWith(
        saved,
        expect.objectContaining({ bcscEvent: BCSCEvent.Renewal })
      )
      expect(emitAlert).not.toHaveBeenCalled()
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
    })

    it('does nothing on the next check once the event is saved', async () => {
      const token = expireToken()
      const savedBeforeTheEventWasKept = { ...tokenToCredentialMetadata(token), bcscEvent: undefined }
      await runSuccessfulCheck(token, savedBeforeTheEventWasKept)
      const saved = replaceCredentialMetadataIfUnchanged.mock.calls[0][1]
      replaceCredentialMetadataIfUnchanged.mockClear()

      await runSuccessfulCheck(token, saved)

      expect(replaceCredentialMetadataIfUnchanged).not.toHaveBeenCalled()
      expect(emitAlert).not.toHaveBeenCalled()
    })
  })

  describe('onFail', () => {
    it('should navigate to DeviceInvalidated modal when reason Cancel', async () => {
      const mockIdToken = createMockIdToken({
        bcsc_event: BCSCEvent.Cancel,
        bcsc_reason: BCSCReason.Cancel,
      })
      const getIdToken = jest.fn().mockResolvedValue(mockIdToken)
      const check = new EventReasonAlertsSystemCheck(
        getIdToken,
        emitAlert,
        undefined,
        replaceCredentialMetadataIfUnchanged,
        mockUtils,
        mockNavigation
      )

      await check.runCheck()
      check.onFail()

      expect(replaceCredentialMetadataIfUnchanged).toHaveBeenCalledWith(
        undefined,
        expect.objectContaining({ bcscEvent: BCSCEvent.Cancel, bcscReason: BCSCReason.Cancel })
      )
      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCModals.DeviceInvalidated, {
        invalidationReason: BCSCReason.Cancel,
      })
      expect(emitAlert).not.toHaveBeenCalled()
    })

    it('guards the save on the details the check compared against', async () => {
      const saved = tokenToCredentialMetadata(
        createMockIdToken({ bcsc_event: BCSCEvent.Authorization, bcsc_reason: BCSCReason.ApprovedByAgent })
      )
      const mockIdToken = createMockIdToken({ bcsc_event: BCSCEvent.Renewal, bcsc_reason: BCSCReason.Renew })
      const check = new EventReasonAlertsSystemCheck(
        jest.fn().mockResolvedValue(mockIdToken),
        emitAlert,
        saved,
        replaceCredentialMetadataIfUnchanged,
        mockUtils,
        mockNavigation
      )

      await check.runCheck()
      check.onFail()

      expect(replaceCredentialMetadataIfUnchanged).toHaveBeenCalledWith(saved, tokenToCredentialMetadata(mockIdToken))
      expect(emitAlert).toHaveBeenCalledTimes(1)
    })

    it('should pass without a save or an alert when the saved details match the token', async () => {
      const mockIdToken = createMockIdToken({
        bcsc_event: BCSCEvent.Expire,
        bcsc_reason: BCSCReason.ExpiredBySystem,
      })
      const metadata = tokenToCredentialMetadata(mockIdToken)
      const getIdToken = jest.fn().mockResolvedValue(mockIdToken)
      const check = new EventReasonAlertsSystemCheck(
        getIdToken,
        emitAlert,
        metadata,
        replaceCredentialMetadataIfUnchanged,
        mockUtils,
        mockNavigation
      )

      await expect(check.runCheck()).resolves.toBe(true)

      expect(replaceCredentialMetadataIfUnchanged).not.toHaveBeenCalled()
      expect(emitAlert).not.toHaveBeenCalled()
    })

    it('should do nothing when onFail runs before runCheck', () => {
      const getIdToken = jest.fn()
      const check = new EventReasonAlertsSystemCheck(
        getIdToken,
        emitAlert,
        undefined,
        replaceCredentialMetadataIfUnchanged,
        mockUtils,
        mockNavigation
      )

      check.onFail()

      expect(replaceCredentialMetadataIfUnchanged).not.toHaveBeenCalled()
      expect(emitAlert).not.toHaveBeenCalled()
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
    })
    // With no saved details the first check on a device alerts on a Renewal; this pins that on purpose
    it('should render an alert with CARD_STATUS_UPDATED event when reason Renew', async () => {
      const mockIdToken = createMockIdToken({
        bcsc_event: BCSCEvent.Renewal,
        bcsc_reason: BCSCReason.Renew,
      })
      const getIdToken = jest.fn().mockResolvedValue(mockIdToken)
      const check = new EventReasonAlertsSystemCheck(
        getIdToken,
        emitAlert,
        undefined,
        replaceCredentialMetadataIfUnchanged,
        mockUtils,
        mockNavigation
      )
      await check.runCheck()
      check.onFail()

      expect(emitAlert).toHaveBeenCalledWith(
        'Alerts.AccountUpdated.Title',
        'Alerts.AccountUpdated.Description',
        expect.objectContaining({
          event: AppEventCode.CARD_STATUS_UPDATED,
          actions: [
            {
              text: 'Alerts.Actions.DefaultOK',
              style: 'cancel',
            },
          ],
        })
      )
    })
    it('should save the expiry with the account details, without alerting, when the event is Expire', async () => {
      const mockIdToken = createMockIdToken({
        bcsc_event: BCSCEvent.Expire,
        bcsc_reason: BCSCReason.ExpiredBySystem,
      })
      const getIdToken = jest.fn().mockResolvedValue(mockIdToken)
      const check = new EventReasonAlertsSystemCheck(
        getIdToken,
        emitAlert,
        undefined,
        replaceCredentialMetadataIfUnchanged,
        mockUtils,
        mockNavigation
      )
      await check.runCheck()
      check.onFail()

      // The saved event is what marks the card inactive, so it is the only write.
      expect(replaceCredentialMetadataIfUnchanged).toHaveBeenCalledWith(
        undefined,
        expect.objectContaining({ bcscEvent: BCSCEvent.Expire, bcscReason: BCSCReason.ExpiredBySystem })
      )
      expect(replaceCredentialMetadataIfUnchanged).toHaveBeenCalledTimes(1)
      // ias-ios suppresses the expiry alert deliberately (IASP-12489); v4 matches it.
      expect(emitAlert).not.toHaveBeenCalled()
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
    })

    it('should render an alert with CARD_TYPE_CHANGED event when reason Replace', async () => {
      const mockIdToken = createMockIdToken({
        bcsc_event: BCSCEvent.Replace,
        bcsc_reason: BCSCReason.Replace,
      })
      const getIdToken = jest.fn().mockResolvedValue(mockIdToken)
      const check = new EventReasonAlertsSystemCheck(
        getIdToken,
        emitAlert,
        undefined,
        replaceCredentialMetadataIfUnchanged,
        mockUtils,
        mockNavigation
      )
      await check.runCheck()
      check.onFail()

      expect(emitAlert).toHaveBeenCalledWith(
        'Alerts.AccountUpdated.Title',
        'Alerts.AccountUpdated.Description',
        expect.objectContaining({
          event: AppEventCode.CARD_TYPE_CHANGED,
          actions: [
            {
              text: 'Alerts.Actions.DefaultOK',
              style: 'cancel',
            },
          ],
        })
      )
    })
  })
})
