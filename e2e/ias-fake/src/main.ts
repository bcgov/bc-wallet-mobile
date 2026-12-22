import 'reflect-metadata'

import { Logger } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'

import { AppModule } from './app.module.js'
import { AppConfig } from './config/app-config.js'
import { configureApp } from './configure-app.js'

const bootstrap = async () => {
  const app = await NestFactory.create<NestExpressApplication>(AppModule)
  configureApp(app)
  // `docker stop` sends SIGTERM and Ctrl-C on a foreground `docker run` sends SIGINT; Node as PID 1 ignores both without a handler.
  app.enableShutdownHooks(['SIGTERM', 'SIGINT'])
  const config = app.get(AppConfig)
  await app.listen(config.port)
  Logger.log(
    `IAS fake (NOT PRODUCTION) listening on port ${config.port}; base URL ${config.publicBaseUrlOverride ?? 'from request Host'}`,
    'Bootstrap'
  )
}
await bootstrap()
