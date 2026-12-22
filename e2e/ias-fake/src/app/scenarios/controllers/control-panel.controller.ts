import { Controller, Get, Header, Param, Req, Res, StreamableFile } from '@nestjs/common'
import type { Request, Response } from 'express'

import { CONTROL_PAGE_CSP, CONTROL_PAGE_HTML } from '../assets/control-page.js'
import type { CatalogueView, ClientsView } from '../dto/control-panel.dto.js'
import { ControlPageAssetsService } from '../services/control-page-assets.service.js'
import { ControlPanelService } from '../services/control-panel.service.js'

// No RouteName: like the rest of /__fake, these are never faulted or logged.
@Controller('__fake')
export class ControlPanelController {
  constructor(
    private readonly panel: ControlPanelService,
    private readonly assets: ControlPageAssetsService
  ) {}

  @Get('clients')
  clients(): ClientsView {
    return this.panel.clients()
  }

  @Get('catalogue')
  catalogue(): CatalogueView {
    return this.panel.catalogue()
  }

  // The page names its assets and API relative to itself, so the trailing-slash form, which would resolve them one
  // level too deep, is sent back to the bare path. A relative Location keeps any path prefix in front of the fake.
  @Get('ui')
  ui(@Req() req: Request, @Res() res: Response): void {
    if (req.path.endsWith('/')) {
      res.redirect(302, '../ui')
      return
    }
    res
      .set({
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': CONTROL_PAGE_CSP,
      })
      .send(CONTROL_PAGE_HTML)
  }

  @Get('ui/assets/:name')
  @Header('Cache-Control', 'public, max-age=3600')
  @Header('X-Content-Type-Options', 'nosniff')
  uiAsset(@Param('name') name: string): StreamableFile {
    const asset = this.assets.asset(name)
    return new StreamableFile(asset.body, { type: asset.type, length: asset.body.length })
  }
}
