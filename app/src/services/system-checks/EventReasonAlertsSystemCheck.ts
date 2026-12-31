import { compareCredentialMetadata, tokenToCredentialMetadata } from '@/bcsc-theme/contexts/BCSCIdTokenContext'
import { BCSCModals } from '@/bcsc-theme/types/navigators'
import { BCSCEvent, BCSCReason, IdToken } from '@/bcsc-theme/utils/id-token'
import { AlertOptions } from '@/contexts/ErrorAlertContext'
import { AppEventCode } from '@/events/appEventCode'
import { CredentialMetadata } from '@/store'
import { SystemCheckNavigation, SystemCheckStrategy, SystemCheckUtils } from './system-checks'

/** `replaceCredentialMetadataIfUnchanged` from `useBCSCCredential`. */
type ReplaceCredentialMetadataIfUnchanged = (expected: CredentialMetadata | undefined, next: CredentialMetadata) => void

/**
 * Checks token metadata and renders a modal or alert
 * Reasons:
 * Cancel
 *  - displays a modal instructing user to reset their app; the saved event also marks the card inactive
 *
 * Expire:
 *  - saved with the account details, which is what marks the card inactive; no alert (see IASP-12489)
 *
 * Renew:
 *  - emits an alert informing the user their information has been updated
 *
 * Replace:
 *  - emits an alert informing the user their card type has changed
 *
 * Details saved before the event was kept, or whose event alone changed, are saved again without an alert.
 */
export class EventReasonAlertsSystemCheck implements SystemCheckStrategy {
  private readonly navigation: SystemCheckNavigation
  private readonly getIdToken: () => Promise<IdToken>
  private readonly emitAlert: (title: string, body: string, options?: AlertOptions) => void
  private readonly credentialMetadata: CredentialMetadata | undefined
  private readonly replaceCredentialMetadataIfUnchanged: ReplaceCredentialMetadataIfUnchanged
  private readonly utils: SystemCheckUtils
  private event: BCSCEvent | undefined
  private reason: BCSCReason | undefined
  private tokenMetadata: CredentialMetadata | undefined

  constructor(
    getIdToken: () => Promise<IdToken>,
    emitAlert: (title: string, body: string, options?: AlertOptions) => void,
    metadata: CredentialMetadata | undefined,
    replaceCredentialMetadataIfUnchanged: ReplaceCredentialMetadataIfUnchanged,
    utils: SystemCheckUtils,
    navigation: SystemCheckNavigation
  ) {
    this.getIdToken = getIdToken
    this.emitAlert = emitAlert
    this.utils = utils
    this.credentialMetadata = metadata
    this.replaceCredentialMetadataIfUnchanged = replaceCredentialMetadataIfUnchanged
    this.navigation = navigation
  }

  async runCheck(): Promise<boolean> {
    const token = await this.getIdToken()
    this.tokenMetadata = tokenToCredentialMetadata(token)
    this.event = token.bcsc_event
    this.reason = token.bcsc_reason

    // if the event is a cancel, this app will need to be reset, no need to continue
    if (token.bcsc_event === BCSCEvent.Cancel) {
      return false
    }

    return compareCredentialMetadata(this.tokenMetadata, this.credentialMetadata)
  }

  onFail() {
    if (!this.event || !this.reason) {
      return
    }

    this.saveIfUnchanged()

    switch (this.event) {
      case BCSCEvent.Cancel:
        this.navigation.navigate(BCSCModals.DeviceInvalidated, { invalidationReason: this.reason })
        break
      case BCSCEvent.Expire:
        // Login, pairing, and Services, will only be usable in emergency mode, but don't force reverification
        break
      case BCSCEvent.Renewal:
        this.alertBuilder(AppEventCode.CARD_STATUS_UPDATED)
        break
      case BCSCEvent.Replace:
        this.alertBuilder(AppEventCode.CARD_TYPE_CHANGED)
        break
      default:
        break
    }
  }

  onSuccess() {
    // No alert, but backfill a missing or changed saved event: isCardInactive reads it
    if (this.tokenMetadata && this.credentialMetadata?.bcscEvent !== this.tokenMetadata.bcscEvent) {
      this.saveIfUnchanged()
    }
  }

  // The batch resolves after its slowest check, so a reset or a newer check can change the saved details
  // first; the save then applies only if they are still the ones this check compared against
  private saveIfUnchanged() {
    if (this.tokenMetadata) {
      this.replaceCredentialMetadataIfUnchanged(this.credentialMetadata, this.tokenMetadata)
    }
  }

  alertBuilder(eventCode: AppEventCode) {
    this.emitAlert(
      this.utils.translation('Alerts.AccountUpdated.Title'),
      this.utils.translation('Alerts.AccountUpdated.Description'),
      {
        event: eventCode,
        actions: [
          {
            text: this.utils.translation('Alerts.Actions.DefaultOK'),
            style: 'cancel',
          },
        ],
      }
    )
  }
}
