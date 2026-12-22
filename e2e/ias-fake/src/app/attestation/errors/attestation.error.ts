/** Not an HttpException, so Nest's JSON filter ignores it and `AttestationErrorFilter` sends a status with no body. */
export class AttestationError extends Error {
  constructor(readonly status: number) {
    super(`attestation ${status}`)
  }
}
