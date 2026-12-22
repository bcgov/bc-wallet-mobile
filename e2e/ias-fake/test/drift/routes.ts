// The registry of every app-facing route and how the drift guard treats it. A ticket that adds an app-facing
// handler adds its entry here and a step to the journey in test/drift/journey.ts. The control API and the Test API
// are not listed: the completeness check excludes them by category.
import { AttestationRoute } from '../../src/app/attestation/attestation.routes.js'
import { CardtapRoute } from '../../src/app/cardtap/cardtap.routes.js'
import { EvidenceRoute } from '../../src/app/evidence/evidence.routes.js'
import { UserinfoRoute } from '../../src/app/userinfo/userinfo.routes.js'
import { VideoRoute } from '../../src/app/video/video.routes.js'
import { IasRoute } from '../../src/common/route-name/route-name.decorator.js'

export type Contract = { status: number; parts: Record<string, string> }

export type NoBody = { status: number; reason: string }

const REGISTRATION_TOKEN = { registration_access_token: 'RegistrationTokenClaims' }

export const CONTRACTS: Record<string, Contract> = {
  [IasRoute.Discovery]: { status: 200, parts: { body: 'DiscoveryFields' } },
  [IasRoute.Jwks]: { status: 200, parts: { body: 'JWKResponseData' } },
  [IasRoute.Register]: { status: 201, parts: { body: 'RegistrationResponseData', ...REGISTRATION_TOKEN } },
  [IasRoute.RegisterRead]: { status: 200, parts: { body: 'ServerClientRegistrationView', ...REGISTRATION_TOKEN } },
  [IasRoute.RegisterUpdate]: { status: 200, parts: { body: 'RegistrationResponseData', ...REGISTRATION_TOKEN } },
  [IasRoute.Nonces]: { status: 200, parts: { body: 'NonceResponseData' } },
  [IasRoute.DeviceAuthorization]: { status: 200, parts: { body: 'DeviceAuthorizationResponse' } },
  [IasRoute.Barcodes]: { status: 200, parts: { body: 'DeviceAuthorizationResponse' } },
  [IasRoute.Token]: {
    status: 200,
    parts: {
      body: 'TokenResponse',
      id_token: 'IdToken',
      access_token: 'TokenExpiryClaims',
      refresh_token: 'TokenExpiryClaims',
    },
  },
  [IasRoute.Userinfo]: { status: 200, parts: { claims: 'UserInfoResponseData' } },
  [IasRoute.ClientMetadata]: { status: 200, parts: { body: 'MetadataResponseData' } },
  [IasRoute.CardtapStatus]: { status: 200, parts: { body: 'ServerStatusResponseData' } },
  [IasRoute.CardtapTerms]: { status: 200, parts: { body: 'TermsOfUseResponseData' } },
  [IasRoute.LoginAssertion]: { status: 200, parts: { body: 'PairingCodeLoginClientMetadata' } },
  [EvidenceRoute.EmailCreate]: { status: 201, parts: { body: 'EmailVerificationFields' } },
  [EvidenceRoute.Metadata]: { status: 200, parts: { body: 'EvidenceMetadataResponseData' } },
  [EvidenceRoute.VerificationCreate]: { status: 201, parts: { body: 'VerificationResponseData' } },
  [EvidenceRoute.VerificationPrompts]: { status: 200, parts: { body: 'VerificationResponseData' } },
  [EvidenceRoute.VerificationSubmit]: { status: 200, parts: { body: 'VerificationSubmitResponseData' } },
  [EvidenceRoute.VerificationStatus]: { status: 200, parts: { body: 'VerificationStatusResponseData' } },
  [EvidenceRoute.PhotoCreate]: { status: 201, parts: { body: 'UploadEvidenceResponseData' } },
  [EvidenceRoute.VideoCreate]: { status: 201, parts: { body: 'VideoUploadFields' } },
  [EvidenceRoute.DocumentCreate]: { status: 201, parts: { body: 'DocumentUploads' } },
  [VideoRoute.SessionCreate]: { status: 201, parts: { body: 'VideoSession' } },
  [VideoRoute.CallCreate]: { status: 201, parts: { body: 'VideoCall' } },
  [VideoRoute.Destinations]: { status: 200, parts: { body: 'VideoDestinations' } },
  [VideoRoute.ServiceHours]: { status: 200, parts: { body: 'ServiceHours' } },
}

export const NO_BODY: Record<string, NoBody> = {
  [IasRoute.RegisterDelete]: { status: 204, reason: 'the app reads only the status' },
  [IasRoute.Attestations]: { status: 201, reason: 'the app reads only the status' },
  [AttestationRoute.Status]: { status: 200, reason: 'the app reads only the status' },
  [CardtapRoute.PairingsDelete]: { status: 200, reason: 'the app reads nothing' },
  [EvidenceRoute.EmailConfirm]: { status: 200, reason: 'the app types the call put<void>' },
  [EvidenceRoute.Upload]: { status: 200, reason: 'the app types the upload put<any> and reads no field from it' },
  [EvidenceRoute.VerificationCancel]: {
    status: 204,
    reason: 'the app types the cancel delete<any> and reads no field from it',
  },
  [VideoRoute.SessionDelete]: { status: 204, reason: 'the app reads nothing' },
  [VideoRoute.SessionUpdate]: {
    status: 200,
    reason: 'the app types a VideoSession, but the answer is an empty body, which the app never reads',
  },
  [VideoRoute.CallUpdate]: {
    status: 200,
    reason: 'the app types a VideoCall, but the answer is an empty body, which the app never reads',
  },
}

export const EXEMPT: Record<string, string> = {
  [UserinfoRoute.Picture]:
    'binary image/jpeg that the app reads as an ArrayBuffer (getPicture in useUserApi.tsx); bytes and content type are checked in test/userinfo.e2e-spec.ts',
  [IasRoute.AccountDevices]:
    'text/html the app renders in a WebView and never parses (WebViewContent.tsx, opened from Home.tsx and MainSettingsScreen.tsx); status, content type and the bearer check are in test/account.e2e-spec.ts, and the journey loads it for every persona',
  [IasRoute.Account]:
    'text/html the app never loads: it uses account_endpoint only to match URLs (WebViewContent.tsx, useMetadataApi.tsx); the public 200 is checked in test/account.e2e-spec.ts, and the journey GETs it only as coverage of the advertised endpoint',
}
