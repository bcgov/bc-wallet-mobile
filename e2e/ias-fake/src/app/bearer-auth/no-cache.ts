import type { Response } from 'express'

export const setNoCacheHeaders = (res: Response): void => {
  res.set({ 'Cache-Control': 'no-cache, no-store, max-age=0, must-revalidate', Pragma: 'no-cache', Expires: '0' })
}
