import { Reflector } from '@nestjs/core'

/**
 * Stable names for the IAS routes the fake serves, so scenarios can target a
 * fault at a route without depending on its path. Every IAS route the fake serves
 * has a name here; a ticket that builds a handler for a newly advertised path adds its member.
 */
export enum IasRoute {
  Discovery = 'discovery',
  Jwks = 'jwks',
  Register = 'register',
  RegisterRead = 'register_read',
  RegisterUpdate = 'register_update',
  RegisterDelete = 'register_delete',
  DeviceAuthorization = 'device_authorization',
  Token = 'token',
  Userinfo = 'userinfo',
  CardtapStatus = 'cardtap_status',
  CardtapTerms = 'cardtap_terms',
  LoginAssertion = 'login_assertion',
  Nonces = 'nonces',
  Attestations = 'attestations',
  ClientMetadata = 'client_metadata',
  Services = 'services',
  Barcodes = 'barcodes',
  Evidence = 'evidence',
  Video = 'video',
  Account = 'account',
  AccountDevices = 'account_devices',
  Credential = 'credential',
}

/**
 * Tags a handler (or a whole controller) with its route name: an `IasRoute`, or a
 * module-local string for routes not listed there. Read it with
 * `reflector.getAllAndOverride(RouteName, [ctx.getHandler(), ctx.getClass()])`.
 */
export const RouteName = Reflector.createDecorator<IasRoute | string>()
