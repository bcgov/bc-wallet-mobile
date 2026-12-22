// Regenerates test/drift/app-schemas.json from the app's response types in this checkout.
//
//   yarn drift:generate   writes the file
//   yarn drift:check      writes nothing, and fails when the file is stale
//
// Node runs this by stripping types, so it stays self-contained: node builtins and two packages, no
// relative imports, erasable TypeScript only.
import { createHash } from 'node:crypto'
import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { format, resolveConfig } from 'prettier'
import { createGenerator } from 'ts-json-schema-generator'

const BCSC = 'app/src/bcsc-theme'

// The app files that declare each type, relative to the repo root. `expose: 'all'` is needed for
// `JWKResponseData`, which the app does not export.
const SOURCES: Record<string, string> = {
  TokenResponse: `${BCSC}/api/hooks/useTokens.tsx`,
  IdToken: `${BCSC}/utils/id-token.ts`,
  DeviceAuthorizationResponse: `${BCSC}/api/hooks/useAuthorizationApi.tsx`,
  RegistrationResponseData: `${BCSC}/api/hooks/useRegistrationApi.tsx`,
  NonceResponseData: `${BCSC}/api/hooks/useRegistrationApi.tsx`,
  ServerClientRegistrationView: `${BCSC}/utils/key-recovery.ts`,
  UserInfoResponseData: `${BCSC}/api/hooks/useUserApi.tsx`,
  ServerStatusResponseData: `${BCSC}/api/hooks/useConfigApi.tsx`,
  TermsOfUseResponseData: `${BCSC}/api/hooks/useConfigApi.tsx`,
  MetadataResponseData: `${BCSC}/api/hooks/useMetadataApi.tsx`,
  VideoSession: `${BCSC}/api/hooks/useVideoCallApi.tsx`,
  VideoCall: `${BCSC}/api/hooks/useVideoCallApi.tsx`,
  VideoDestinations: `${BCSC}/api/hooks/useVideoCallApi.tsx`,
  ServiceHours: `${BCSC}/api/hooks/useVideoCallApi.tsx`,
  JWKResponseData: `${BCSC}/api/client.ts`,
  EvidenceMetadataResponseData: `${BCSC}/api/hooks/useEvidenceApi.tsx`,
  VerificationResponseData: `${BCSC}/api/hooks/useEvidenceApi.tsx`,
  VerificationStatusResponseData: `${BCSC}/api/hooks/useEvidenceApi.tsx`,
  VerificationSubmitResponseData: `${BCSC}/api/hooks/useEvidenceApi.tsx`,
  UploadEvidenceResponseData: `${BCSC}/api/hooks/useEvidenceApi.tsx`,
  PairingCodeLoginClientMetadata: `${BCSC}/api/hooks/usePairingApi.tsx`,
}

// Only the paths the types import from, so the extraction stays small and React Native is never type-checked.
const SOURCE_PATHS = ['app/src', 'app/tsconfig.json', 'tsconfig-base.json', 'packages/bcsc-core/src']

const OUTPUT = join(import.meta.dirname, 'app-schemas.json')
const REPO_ROOT = join(import.meta.dirname, '../../../..')

const checkOnly = process.argv.includes('--check')

// Copied away from the repo's node_modules, so the output is the same whether or not the app is installed.
const workDir = mkdtempSync(join(tmpdir(), 'drift-app-'))
try {
  for (const path of SOURCE_PATHS) cpSync(join(REPO_ROOT, path), join(workDir, path), { recursive: true })

  const schemas: Record<string, { source: string; schema: unknown }> = {}
  for (const [type, source] of Object.entries(SOURCES)) {
    const { $schema: _dropped, ...schema } = createGenerator({
      path: join(workDir, source),
      tsconfig: join(workDir, 'app/tsconfig.json'),
      type,
      skipTypeCheck: true,
      additionalProperties: true,
      expose: 'all',
      topRef: false,
      jsDoc: 'none',
    }).createSchema(type)
    schemas[type] = { source, schema }
  }

  // The spec recomputes this from the file, so a hand edit to `schemas` fails it.
  const schemasSha256 = createHash('sha256').update(JSON.stringify(schemas)).digest('hex')
  const document = { schemasSha256, schemas }
  const options = (await resolveConfig(OUTPUT)) ?? {}
  const text = await format(JSON.stringify(document), { ...options, parser: 'json' })

  if (checkOnly) {
    if (readFileSync(OUTPUT, 'utf8') !== text) {
      console.error(
        "The app's response types changed. Run `yarn drift:generate` in e2e/ias-fake and commit the result."
      )
      process.exitCode = 1
    }
  } else {
    // Written beside the target and renamed over it, so a failed run leaves the committed snapshot as it was.
    const partial = `${OUTPUT}.${process.pid}.tmp`
    writeFileSync(partial, text)
    renameSync(partial, OUTPUT)
    console.log(`Wrote ${OUTPUT}`)
  }
} finally {
  rmSync(workDir, { recursive: true, force: true })
}
