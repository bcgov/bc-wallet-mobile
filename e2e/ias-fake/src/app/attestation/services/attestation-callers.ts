import { ConflictException, NotFoundException } from '@nestjs/common'

import { ClientStore } from '../../../common/store/client.store.js'
import { DeviceRegistrationsService } from '../../device-registrations/services/device-registrations.service.js'

/**
 * A QR from a client that cannot approve a transfer would only be refused, so the helper refuses to mint it.
 * @throws NotFoundException for a client that never registered; ConflictException for one with no approved identity.
 */
export const requireEnrolled = (
  clientId: string,
  clients: ClientStore,
  registrations: DeviceRegistrationsService
): void => {
  if (clients.get(clientId) === undefined) throw new NotFoundException({ error: 'unknown_client' })
  if (registrations.identityIdOf(clientId) === undefined) {
    throw new ConflictException({ error: 'client_not_enrolled' })
  }
}
