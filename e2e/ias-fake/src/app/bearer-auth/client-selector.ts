import { NotFoundException } from '@nestjs/common'

import type { DeviceCodeStore } from '../../common/store/device-code.store.js'
import { parseSelector, type Selector } from '../scenarios/services/scenario-selector.parser.js'

/**
 * Callers handle the `global` and `unattributed` selectors before calling this.
 * @throws NotFoundException `unknown_usercode`. A `client_id` is returned as given, known or not.
 */
export const clientIdFor = (selector: Pick<Selector, 'name' | 'value'>, deviceCodes: DeviceCodeStore): string => {
  if (selector.name !== 'usercode') return selector.value
  const record = deviceCodes.getByUserCode(selector.value)
  if (record === undefined) throw new NotFoundException({ error: 'unknown_usercode' })
  return record.clientId
}

/** @throws BadRequestException unless exactly one of `client_id` and `usercode` is given; NotFoundException for an unknown usercode. */
export const clientIdFromQuery = (query: unknown, deviceCodes: DeviceCodeStore): string => {
  const selector = parseSelector(query, ['client_id', 'usercode'], true)
  if (selector === undefined) throw new Error('parseSelector returned nothing for a required selector')
  return clientIdFor(selector, deviceCodes)
}
