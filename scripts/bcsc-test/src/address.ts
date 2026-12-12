import { contextHost } from './config.ts'
import { CliError, ExitCode } from './exit-codes.ts'
import { readJson, sendApiRequest } from './request.ts'
import type { HandlerContext } from './spec.ts'

const OUTCOME_UNKNOWN = 'The outcome is unknown; check the account address before retrying.'

const normalizeCsn = (typed: string): string => {
  const csn = typed.trim().toUpperCase()
  if (!/^[A-Z0-9]+$/.test(csn)) {
    throw new CliError(
      `"${typed}" is not a CSN: expected letters and digits only. This command takes a card serial number, not a usercode. Nothing was sent.`
    )
  }
  return csn
}

const requiredFlag = (ctx: HandlerContext, name: string): string => {
  const value = ctx.flags[name]
  const trimmed = typeof value === 'string' ? value.trim() : ''
  if (!trimmed) throw new CliError(`--${name} is required.`)
  return trimmed
}

// A repeat sends a new update that supersedes any pending one, so every failure that may have reached IAS says to check first.
const mayHaveChanged = (status: number): string =>
  `IAS answered with status ${status} after the request was sent, so it may have accepted the update. ${OUTCOME_UNKNOWN}`

// 501 keeps its own message: IAS says it does not implement the operation, so nothing was changed.
const serverErrors = (): Partial<Record<number, string>> =>
  Object.fromEntries(
    Array.from({ length: 100 }, (_, offset) => 500 + offset)
      .filter((status) => status !== 501)
      .map((status) => [status, mayHaveChanged(status)])
  )

const addressErrors = (host: string): Partial<Record<number, string>> => ({
  400: 'IAS rejected the update. It accepts one only for the CSN of a card in effect that has an ICBC client ID, PHN, issue date and known card type. An unknown CSN gets the same answer; after a renew or replace, use the new CSN.',
  404: `No address-update endpoint was found on ${host}. Check --hostname, and that the test API is deployed there.`,
  ...serverErrors(),
})

const incomingUpdateId = async (response: Response): Promise<string | number | undefined> => {
  const body = response.status === 200 ? await readJson(response) : undefined
  const { status, incomingAddressUpdateId: id } = (body ?? {}) as {
    status?: unknown
    incomingAddressUpdateId?: unknown
  }
  if (status !== 'Received') throw new CliError(`IAS answered unexpectedly. ${OUTCOME_UNKNOWN}`)
  return typeof id === 'string' || typeof id === 'number' ? id : undefined
}

export const updateAddress = async (ctx: HandlerContext): Promise<number> => {
  const csn = normalizeCsn(ctx.args.csn)
  const cardAddressLine1 = requiredFlag(ctx, 'line1')
  const city = requiredFlag(ctx, 'city').toUpperCase()
  const province = requiredFlag(ctx, 'province').toUpperCase()
  const postalCode = requiredFlag(ctx, 'postal-code').toUpperCase()
  const host = contextHost(ctx)
  const response = await sendApiRequest(ctx, host, {
    method: 'POST',
    path: `/accounts/${encodeURIComponent(csn)}/address-update`,
    // IAS reads city and province from the last address line, so line 2 is built from the flags to match them.
    body: { cardAddressLine1, cardAddressLine2: `${city} ${province}`, city, province, postalCode },
    errors: addressErrors(host),
    redirect: 'manual',
    outcomeUnknown: OUTCOME_UNKNOWN,
  })
  if (!response) return ExitCode.ok
  const id = await incomingUpdateId(response)
  ctx.io.stdout(
    `IAS accepted the address update for ${csn} on ${host}${id === undefined ? '' : ` (update ${id})`}. It is applied after the response, so check the account to confirm.\n`
  )
  return ExitCode.ok
}
