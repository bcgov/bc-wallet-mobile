import { HttpException } from '@nestjs/common'

export class AccountUnauthorizedError extends HttpException {
  constructor() {
    super('Unauthorized', 401)
  }
}
