import { CliError } from './exit-codes.ts'

// The app shows the usercode as XXXX-XXXX; IAS takes only the eight characters.
export const normalizeUsercode = (typed: string): string => {
  const usercode = typed.replaceAll(/[\s-]/g, '').toUpperCase()
  if (!/^[A-Z0-9]{8}$/.test(usercode)) {
    throw new CliError(`"${typed}" is not a usercode: expected 8 letters or digits, e.g. NCNF-ZNTB. Nothing was sent.`)
  }
  return usercode
}
