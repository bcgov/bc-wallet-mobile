import { Injectable, NotFoundException } from '@nestjs/common'
import { readFileSync } from 'node:fs'

export type ControlPageAsset = { body: Buffer; type: string }

const TYPES: Record<string, string> = {
  'BCSans-Regular.woff2': 'font/woff2',
  'BCSans-Bold.woff2': 'font/woff2',
  'bc-logo.png': 'image/png',
}

// The build copies assets/ui into dist beside the compiled page, so this path holds under src and dist alike.
const DIRECTORY = new URL('../assets/ui/', import.meta.url)

@Injectable()
export class ControlPageAssetsService {
  // Read at startup, so an image that lost its assets fails to boot rather than serving an unstyled page.
  private readonly assets = new Map<string, ControlPageAsset>(
    Object.entries(TYPES).map(([name, type]) => [name, { body: readFileSync(new URL(name, DIRECTORY)), type }])
  )

  /** @throws NotFoundException for any name the page does not use. */
  asset(name: string): ControlPageAsset {
    const asset = this.assets.get(name)
    if (asset === undefined) throw new NotFoundException()
    return asset
  }
}
