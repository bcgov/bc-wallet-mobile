/** Not an HttpException, so Nest's JSON filter ignores it and `EvidenceErrorFilter` writes the body. */
export class EvidenceError extends Error {
  constructor(
    readonly status: number,
    readonly body?: string | { message: string }
  ) {
    super(`evidence ${status}`)
  }
}

export const unauthorized = () => new EvidenceError(401, { message: 'Unauthorized' })

export const badRequest = (message: string) => new EvidenceError(400, message)

export const notFound = () => new EvidenceError(404)

export const invalidParameter = (message: string) => new EvidenceError(400, { message })

export const resourceNotFound = () => new EvidenceError(404, { message: 'Not Found' })

export const serverError = () => new EvidenceError(500, { message: 'Internal Server Error' })

export const conflict = () => new EvidenceError(409, { message: 'Conflict' })
