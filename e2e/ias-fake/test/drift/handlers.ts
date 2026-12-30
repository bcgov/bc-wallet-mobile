import { RequestMethod, type Type } from '@nestjs/common'
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js'
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'

import { TestApiModule } from '../../src/app/test-api/test-api.module.js'
import { RouteName } from '../../src/common/route-name/route-name.decorator.js'

export type AppFacingHandler = {
  method: string
  path: string
  /** `Controller.method`, for failure messages. */
  handler: string
  /** The handler's `RouteName`; undefined when the handler is untagged. */
  name: string | undefined
}

const CONTROL_API_PREFIX = '__fake'

const joinPath = (...segments: string[]) =>
  '/' +
  segments
    .map((segment) => segment.replace(/^\/|\/$/g, ''))
    .filter(Boolean)
    .join('/')

const firstPath = (metadata: unknown): string => {
  const first: unknown = Array.isArray(metadata) ? metadata[0] : metadata
  return typeof first === 'string' ? first : ''
}

const handlersOf = (controller: Type, reflector: Reflector, scanner: MetadataScanner): AppFacingHandler[] => {
  const controllerPath = firstPath(Reflect.getMetadata(PATH_METADATA, controller))
  const handlers: AppFacingHandler[] = []
  for (const key of scanner.getAllMethodNames(controller.prototype as object)) {
    const fn = (controller.prototype as Record<string, unknown>)[key]
    if (typeof fn !== 'function') continue
    const method = Reflect.getMetadata(METHOD_METADATA, fn) as RequestMethod | undefined
    if (method === undefined) continue
    handlers.push({
      method: RequestMethod[method],
      path: joinPath(controllerPath, firstPath(Reflect.getMetadata(PATH_METADATA, fn))),
      handler: `${controller.name}.${key}`,
      name: reflector.getAllAndOverride<string | undefined>(RouteName, [fn, controller]),
    })
  }
  return handlers
}

/**
 * Every HTTP handler the booted app serves for the app, found from Nest's own route metadata. The control API
 * (controllers under `__fake`) and the Test API (controllers declared by `TestApiModule`) are excluded by category.
 */
export const appFacingHandlers = (app: NestExpressApplication): AppFacingHandler[] => {
  const reflector = app.get(Reflector)
  const scanner = app.get(MetadataScanner)
  return app
    .get(DiscoveryService)
    .getControllers()
    .filter((wrapper) => wrapper.host?.metatype !== TestApiModule)
    .flatMap(({ metatype }) => (typeof metatype === 'function' ? [metatype as Type] : []))
    .filter((controller) => !isControlApi(controller))
    .flatMap((controller) => handlersOf(controller, reflector, scanner))
}

const isControlApi = (controller: Type): boolean =>
  firstPath(Reflect.getMetadata(PATH_METADATA, controller)).replace(/^\//, '').startsWith(CONTROL_API_PREFIX)
