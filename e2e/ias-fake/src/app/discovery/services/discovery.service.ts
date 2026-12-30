import { Injectable } from '@nestjs/common'
import type { Request } from 'express'

import { PublicUrlService } from '../../../common/public-url/public-url.service.js'

// Every key the app may read, including endpoints the fake doesn't serve yet.
const ENDPOINT_PATHS = {
  authorization_endpoint: '/device/authorize',
  device_authorization_endpoint: '/device/devicecode',
  token_endpoint: '/device/token',
  userinfo_endpoint: '/device/userinfo',
  jwks_uri: '/device/jwk',
  registration_endpoint: '/device/register',
  attestation_endpoint: '/device/attestations',
  client_metadata_endpoint: '/device/clients/metadata',
  saved_services_endpoint: '/device/services',
  barcodes_endpoint: '/device/barcodes',
  nonces_endpoint: '/device/nonces',
  events_endpoint: '/device/events',
  evidence_endpoint: '/evidence',
  video_call_endpoint: '/video',
  cardtap_endpoint: '/cardtap',
  login_assertion_endpoint: '/cardtap/v3/mobile/assertion',
  terms_endpoint: '/cardtap/v3/terms',
  status_endpoint: '/cardtap/v3/status/{os}/mobile_card',
  account_endpoint: '/account',
  account_devices_endpoint: '/account/embedded/devices',
  credential_endpoint: '/credentials/v1/person',
} as const

// The same values as the app's fallback config.
const CONFIG = {
  pair_device_with_qrcode_supported: true,
  maximum_accounts_per_device: 0,
  multiple_accounts_supported: false,
  attestation_time_to_live: 60,
  allowed_identification_processes: [
    'IDIM L3 Remote BCSC Photo Identity Verification',
    'IDIM L3 Remote BCSC Non-Photo Identity Verification',
    'IDIM L3 Remote Non-BCSC Identity Verification',
  ],
} as const

@Injectable()
export class DiscoveryService {
  constructor(private readonly urls: PublicUrlService) {}

  openidConfiguration(req: Request) {
    const endpoints = Object.fromEntries(
      Object.entries(ENDPOINT_PATHS).map(([key, path]) => [key, this.urls.urlFor(req, path)])
    )
    return {
      issuer: this.urls.urlFor(req, '/device/'),
      ...endpoints,
      ...CONFIG,
    }
  }
}
