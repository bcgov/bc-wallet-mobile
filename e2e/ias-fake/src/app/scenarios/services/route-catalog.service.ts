import { Injectable, OnApplicationBootstrap } from '@nestjs/common'
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core'

import { IasRoute, RouteName } from '../../../common/route-name/route-name.decorator.js'

/**
 * The route names a scenario may target: every `IasRoute`, plus any module-local name
 * found on a registered controller or handler. A name with no handler yet is accepted
 * so a spec can be written before the route is built.
 */
@Injectable()
export class RouteCatalogService implements OnApplicationBootstrap {
  private readonly known = new Set<string>(Object.values(IasRoute))

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
    private readonly reflector: Reflector
  ) {}

  onApplicationBootstrap() {
    for (const wrapper of this.discovery.getControllers()) {
      const prototype = wrapper.metatype?.prototype as object | undefined
      if (!wrapper.metatype || !prototype) continue
      this.add(this.reflector.get(RouteName, wrapper.metatype))
      for (const method of this.scanner.getAllMethodNames(prototype)) {
        this.add(this.reflector.get(RouteName, (prototype as Record<string, () => unknown>)[method]))
      }
    }
  }

  has(name: string): boolean {
    return this.known.has(name)
  }

  names(): string[] {
    return [...this.known].sort((a, b) => (a < b ? -1 : 1))
  }

  private add(name: string | undefined) {
    if (name) this.known.add(name)
  }
}
