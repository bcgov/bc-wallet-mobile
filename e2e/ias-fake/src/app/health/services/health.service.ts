import { Injectable } from '@nestjs/common'

import { AppConfig } from '../../../config/app-config.js'

@Injectable()
export class HealthService {
  constructor(private readonly config: AppConfig) {}

  version() {
    return { version: this.config.version, sha: this.config.gitSha }
  }
}
