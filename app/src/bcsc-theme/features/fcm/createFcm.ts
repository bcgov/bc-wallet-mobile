import { Mode } from '@/constants'
import { AbstractBifoldLogger } from '@bifold/core'
import { PairingService } from '../pairing'
import { VerificationResponseService } from '../verification-response'
import { FcmViewModel } from './FcmViewModel'
import { FcmService } from './services/fcm-service'

/**
 * Builds the app's FCM service and its view model, once, at module scope, and starts the background capture
 * of login challenges there. A push to an Android app that isn't running starts its JS without mounting
 * `<App>`, so a handler registered from `<App>`'s effects would not exist yet and the login request would be
 * dropped.
 *
 * @param logger - Logger for both
 * @param pairingService - Receives the login requests the view model decodes
 * @param verificationResponseService - Receives verification status notifications
 * @param mode - The app being built; only BCSC handles FCM messages
 * @returns The service and view model `FcmServiceProvider` takes
 */
export const createFcm = (
  logger: AbstractBifoldLogger,
  pairingService: PairingService,
  verificationResponseService: VerificationResponseService,
  mode: Mode
): { service: FcmService; viewModel: FcmViewModel } => {
  const service = new FcmService(logger)
  const viewModel = new FcmViewModel(service, logger, pairingService, verificationResponseService, mode)
  viewModel.registerBackgroundCapture()

  return { service, viewModel }
}
