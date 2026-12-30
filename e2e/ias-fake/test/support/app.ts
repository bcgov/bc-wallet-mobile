import type { DynamicModule, Type } from '@nestjs/common'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { Test, TestingModuleBuilder } from '@nestjs/testing'

import { AppModule } from '../../src/app.module.js'
import { configureApp } from '../../src/configure-app.js'

interface TestAppOptions {
  /** Extra modules to boot alongside AppModule, e.g. a test-only controller. */
  imports?: (Type | DynamicModule)[]
  /** Override providers before compiling. */
  customize?: (builder: TestingModuleBuilder) => TestingModuleBuilder
}

/**
 * Boots the full app as main.ts does, listening on loopback: an unbound or
 * wildcard-bound app can be answered by another process on macOS.
 */
export const createTestApp = async ({
  imports = [],
  customize = (builder) => builder,
}: TestAppOptions = {}): Promise<NestExpressApplication> => {
  const moduleRef = await customize(Test.createTestingModule({ imports: [AppModule, ...imports] })).compile()
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    logger: false,
  })
  configureApp(app)
  await app.listen(0, '127.0.0.1')
  return app
}
