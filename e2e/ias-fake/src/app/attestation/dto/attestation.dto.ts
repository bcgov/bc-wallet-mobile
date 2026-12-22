export type AttestationClaims = {
  jti: string
  /** The old device's client id: the attestation's `sub`. */
  approverClientId: string
  /** Seconds since the epoch. */
  exp: number
}

/** The control API's answer: one JWT, as the QR holds it. */
export type AttestationIssued = {
  attestation: string
  jti: string
  /** The QR content: the app's `/static/selfsetup.html` page with the JWT as the query string. */
  url: string
  expires_in: number
}
