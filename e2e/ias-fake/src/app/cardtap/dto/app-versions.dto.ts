import type { AppPlatform } from '../../../common/store/app-version.store.js'

export type AppVersionsView = Record<AppPlatform, { min_build: number; supported_versions: string[] }>

export type SetAppVersionsDto = {
  os?: AppPlatform
  min_build?: number
  supported_versions?: string[]
}
