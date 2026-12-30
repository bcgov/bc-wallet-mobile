import type { AccountSecurityMethod } from 'react-native-bcsc-core'

/** How the user unlocks the app: a PIN (with or without device auth on offer), or device auth alone. */
export enum SecurityMethod {
  PinNoDeviceAuth = 'app_pin_no_device_authn',
  PinWithDeviceAuth = 'app_pin_has_device_authn',
  DeviceAuth = 'device_authentication',
}

// A test pins the two enums to the same values, which is why both conversions retype through `string`
export const toSecurityMethod = (stored: AccountSecurityMethod): SecurityMethod => stored as string as SecurityMethod

export const toNativeSecurityMethod = (method: SecurityMethod): AccountSecurityMethod =>
  method as string as AccountSecurityMethod
