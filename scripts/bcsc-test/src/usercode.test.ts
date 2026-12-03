import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { CliError } from './exit-codes.ts'
import { normalizeUsercode } from './usercode.ts'

describe('normalizeUsercode', () => {
  for (const typed of ['NCNF-ZNTB', 'ncnf-zntb', ' ncnf zntb ', 'NCNFZNTB']) {
    it(`turns ${JSON.stringify(typed)} into NCNFZNTB`, () => {
      assert.equal(normalizeUsercode(typed), 'NCNFZNTB')
    })
  }

  for (const typed of ['', 'NCNF-ZNT', 'NCNF-ZNTBX', 'NCNF_ZNTB', 'NCNF/ZNTB']) {
    it(`rejects ${JSON.stringify(typed)}`, () => {
      assert.throws(() => normalizeUsercode(typed), CliError)
    })
  }
})
