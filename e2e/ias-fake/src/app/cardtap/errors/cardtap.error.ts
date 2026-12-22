/** Not an HttpException, so Nest's JSON filter ignores it and `CardtapErrorFilter` sends a status with no body. */
export class CardtapError extends Error {
  constructor(readonly status: number) {
    super(`cardtap ${status}`)
  }
}
