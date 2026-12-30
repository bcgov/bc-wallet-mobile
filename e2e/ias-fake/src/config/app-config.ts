import { readFileSync } from 'node:fs'

const DEFAULT_PORT = 3000

// Resolves from both src/config (Vitest) and dist/config (built), and the Docker image keeps package.json.
const readPackageVersion = (): string => {
  const raw = readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
  return (JSON.parse(raw) as { version: string }).version
}

const isValidPort = (port: number): boolean => Number.isInteger(port) && port >= 0 && port <= 65535

const parsePort = (value: string | undefined): number => {
  if (!value) return DEFAULT_PORT
  const port = Number(value)
  if (!isValidPort(port)) {
    throw new Error(`PORT must be an integer from 0 to 65535, got "${value}"`)
  }
  return port
}

const trimTrailingSlashes = (url: string): string => {
  let end = url.length
  while (url[end - 1] === '/') end--
  return url.slice(0, end)
}

export class AppConfig {
  constructor(
    readonly port: number,
    /** Set only when PUBLIC_BASE_URL is set; otherwise URLs follow the request's host. */
    readonly publicBaseUrlOverride: string | undefined,
    readonly version: string,
    readonly gitSha: string
  ) {}

  static fromEnv(env: NodeJS.ProcessEnv = process.env): AppConfig {
    return new AppConfig(
      parsePort(env.PORT),
      trimTrailingSlashes(env.PUBLIC_BASE_URL ?? '') || undefined,
      readPackageVersion(),
      env.GIT_SHA || 'dev'
    )
  }
}
