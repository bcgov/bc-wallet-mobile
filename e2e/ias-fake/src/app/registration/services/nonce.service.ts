import { randomBytes } from 'node:crypto'

import { Injectable } from '@nestjs/common'

import type { NonceResponse } from '../dto/nonce-response.dto.js'

@Injectable()
export class NonceService {
  create(): NonceResponse {
    return { nonce: randomBytes(24).toString('base64url') }
  }
}
