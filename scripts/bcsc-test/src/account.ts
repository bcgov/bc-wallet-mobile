import { contextHost } from './config.ts'
import { CliError, ExitCode } from './exit-codes.ts'
import { jsonFields, requireJq, writeJson } from './output.ts'
import { readJson, sendApiRequest } from './request.ts'
import type { FlagValue, HandlerContext } from './spec.ts'

export const ACCOUNT_JSON_FIELDS = ['csn', 'birthDate', 'transactionId']

const CARD_TYPES = ['COMBO', 'STANDALONE', 'NONPHOTO']
const CHOICES = `Choose one of: ${CARD_TYPES.join(', ')}.`
// IAS lists NA in its API but its service always answers it with a 400.
const NA_UNSUPPORTED =
  'NA is not available: the test API cannot create NA accounts, because IAS maps only COMBO, STANDALONE and NONPHOTO. Nothing was sent.'

const ACCOUNT_OUTCOME_UNKNOWN =
  'An account may have been created; running the command again creates another one, so check before retrying.'

const checkCardType = (flag: FlagValue): string => {
  const value = typeof flag === 'string' ? flag.trim().toUpperCase() : ''
  if (!value) throw new CliError(`--card-type is required. ${CHOICES} Nothing was sent.`)
  if (value === 'NA') throw new CliError(NA_UNSUPPORTED)
  if (!CARD_TYPES.includes(value)) {
    throw new CliError(`"${value}" is not a card type. ${CHOICES} Nothing was sent.`)
  }
  return value
}

// Each failure after the request left may have created an account, and a second run creates another.
const mayHaveCreated = (status: number): string =>
  `IAS answered with status ${status} after the request was sent, so an account may have been created. Running the command again creates another one.`

const serverErrors = (): Partial<Record<number, string>> =>
  Object.fromEntries(
    Array.from({ length: 100 }, (_, offset) => 500 + offset)
      .filter((status) => status !== 501)
      .map((status) => [status, mayHaveCreated(status)])
  )

const createErrors = (host: string): Partial<Record<number, string>> => ({
  400: 'IAS rejected the request, and no account was created. That is unexpected for a valid card type; check the IAS server logs.',
  404: `No account endpoint was found on ${host}. Check --hostname, and that the test API is deployed there.`,
  ...serverErrors(),
})

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

const isCalendarDate = (value: string): boolean => {
  const match = DATE_PATTERN.exec(value)
  if (!match) return false
  const [year, month, day] = match.slice(1).map(Number)
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  return year >= 1 && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''

const isDate = (value: unknown): value is string => typeof value === 'string' && isCalendarDate(value)

type Account = { csn: string; birthDate: string; transactionId: string }

const isAccount = (body: Partial<Account> | undefined): body is Account =>
  isText(body?.csn) && isText(body.transactionId) && isDate(body.birthDate)

// Only a 200 carrying all three fields proves the account exists; anything else is ambiguous.
const confirmedAccount = async (response: Response): Promise<Account> => {
  const body = response.status === 200 ? ((await readJson(response)) as Partial<Account> | undefined) : undefined
  if (!isAccount(body)) throw new CliError(`IAS answered unexpectedly. ${ACCOUNT_OUTCOME_UNKNOWN}`)
  const { csn, birthDate, transactionId } = body
  return { csn, birthDate, transactionId }
}

// The account exists by now, so a failing jq must not hide its identifiers.
const printJson = (ctx: HandlerContext, fields: string[], account: Account): void => {
  try {
    writeJson(ctx, fields, account)
  } catch (error) {
    if (ctx.flags.jq === undefined) throw error
    writeJson({ ...ctx, flags: { ...ctx.flags, jq: undefined } }, fields, account)
    throw new CliError(
      '--jq failed after the account was created, so the unfiltered JSON was printed instead. Check the --jq expression.'
    )
  }
}

export const create = async (ctx: HandlerContext): Promise<number> => {
  const fields = jsonFields(ctx.flags, ACCOUNT_JSON_FIELDS)
  const cardType = checkCardType(ctx.flags['card-type'])
  if (ctx.flags.jq !== undefined && ctx.flags['dry-run'] !== true) requireJq(ctx.env)
  const host = contextHost(ctx)
  const response = await sendApiRequest(ctx, host, {
    method: 'POST',
    path: '/accounts',
    body: { cardType },
    errors: createErrors(host),
    redirect: 'manual',
    outcomeUnknown: ACCOUNT_OUTCOME_UNKNOWN,
  })
  if (!response) return ExitCode.ok
  const account = await confirmedAccount(response)
  if (fields) {
    printJson(ctx, fields, account)
  } else {
    ctx.io.stdout(
      `Created a ${cardType} test account on ${host}.\nCSN: ${account.csn}\nBirth date: ${account.birthDate}\nTransaction ID: ${account.transactionId}\n`
    )
  }
  return ExitCode.ok
}
