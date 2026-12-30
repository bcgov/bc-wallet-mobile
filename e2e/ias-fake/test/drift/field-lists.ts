// JSON Schemas for payloads the app reads without a named response type: the fields its call sites use,
// traced by hand, so a change in the app's call sites is not seen by `yarn drift:generate`.

/** The schemas digest these call sites were last traced at; the spec requires it to equal the snapshot's. */
export const TRACED_AT = 'b15f879fcccfba1d05fa0f9876827c6b57017c8642a3871ca98d34daec916ce6'

const string = { type: 'string' } as const
const number = { type: 'number' } as const
const boolean = { type: 'boolean' } as const

const objectWith = (properties: Record<string, object>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
})

// `fetchEndpointsAndConfig` in app/src/bcsc-theme/api/client.ts reads `get<any>`. `credential_flows_supported` is
// left out: the app reads it and the fake leaves it out.
const DISCOVERY_URLS = [
  'issuer',
  'authorization_endpoint',
  'userinfo_endpoint',
  'device_authorization_endpoint',
  'jwks_uri',
  'registration_endpoint',
  'client_metadata_endpoint',
  'saved_services_endpoint',
  'token_endpoint',
  'credential_endpoint',
  'evidence_endpoint',
  'video_call_endpoint',
  'cardtap_endpoint',
  'barcodes_endpoint',
  'account_devices_endpoint',
  'account_endpoint',
  'attestation_endpoint',
]

export const DiscoveryFields = objectWith({
  ...Object.fromEntries(DISCOVERY_URLS.map((key) => [key, string])),
  pair_device_with_qrcode_supported: boolean,
  multiple_accounts_supported: boolean,
  maximum_accounts_per_device: number,
  attestation_time_to_live: number,
  allowed_identification_processes: { type: 'array', items: string },
})

// The create response is `post<any>` in useEvidenceApi.tsx, but the app passes `email_address_id` on as the `string`
// `emailAddressId` of `sendEmailVerificationCode` and as a navigation param. The fake sends a JSON number.
export const EmailVerificationFields = objectWith({ email_address_id: number })

// The fake answers a video upload with `upload_uri` only; the app types it as an `UploadEvidenceResponseData`
// that also requires `label`, and reads only the URI.
export const VideoUploadFields = objectWith({ upload_uri: string })

// The fake answers a document upload with a bare array of uploads, one per image; the app types the whole call as one.
export const DocumentUploads = { type: 'array', items: { $ref: 'UploadEvidenceResponseData' } }

// `isTokenExpired` in utils/token-expiry.ts: a missing `exp` counts as expired.
export const TokenExpiryClaims = objectWith({ exp: number })

// `getRegistrationTokenClientId` in utils/registration-token.ts: `aud` is a non-empty string or an array of exactly one.
const nonEmptyString = { type: 'string', minLength: 1 } as const
export const RegistrationTokenClaims = objectWith({
  aud: { anyOf: [nonEmptyString, { type: 'array', items: nonEmptyString, minItems: 1, maxItems: 1 }] },
})

export const FIELD_LISTS = {
  DiscoveryFields,
  EmailVerificationFields,
  VideoUploadFields,
  DocumentUploads,
  TokenExpiryClaims,
  RegistrationTokenClaims,
}
