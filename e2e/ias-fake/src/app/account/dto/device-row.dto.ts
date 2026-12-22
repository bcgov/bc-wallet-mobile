import type { MobileAppStatus } from '../../../common/store/client.store.js'

export type DeviceRow = {
  nickname?: string
  setUpOn: Date
  status: MobileAppStatus
  expiresOn?: Date
  current: boolean
}
