import type { Response } from 'express'

export const setAccountPageHeaders = (res: Response): void => {
  res.type('html').set('Cache-Control', 'no-store, no-cache, must-revalidate, private')
}
