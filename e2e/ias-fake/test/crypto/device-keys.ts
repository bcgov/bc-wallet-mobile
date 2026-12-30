import type { JsonWebKey } from 'node:crypto'

// NOT PRODUCTION: two distinct committed device key pairs. Both moduli contain '+' and '/' once
// iOS-encoded, so a base64 handling slip shows up in the specs.
export const DEVICE_KEY_A: JsonWebKey = {
  kty: 'RSA',
  n: 'voI9d9dS6LKHH5yr2NlK-P-7iUmAKd0xKq-7OhSyGiP5Njm2OfR8qu-z8ul-RivObcyVrRHntbS-ZWrnkxOLYTUWIvkijmpKDF1i7v8lctlUgbl5P0p-porMa_zhKSdrJAH7MxNZSyDXCZPxoKdzHNzgwjwF-3K1VQ283QyU6bMHB2C2MX3tzHAStnog-cq-TcQupkQejV0VcwlWKZ0WlKz9OwBULsEZDtMjduJ9jhjkcFM9la6KLth9tvbQ8Gieamdg7JLKnu4A-jrbKCN4GH7hJCiB3yOKj9Cb8Hl_rHUU1tMLGhMrCswBCmU-dpmy5E2gtmrlouZnfaR7m5hgZw',
  e: 'AQAB',
  d: 'B4a4y9aTcQ2MhtRMlpodQiNEtof98cXmoj8Vt5XrDulRzZUP4F5Dowi4XTtEsn-o_aiZAhJ7roTuI1lZL9dpmnTbjlvuNcjNo6fb8IE0aqawQKe-gWeaA4c8PY_q4NmQQyM-O8L_Qok7mSZhjnt5uPbatdjVNlYVkaLcowb9xqBj_4FPMvy7gTJ3MgBdlsXPcGPjroTX6ornWYEu14D173h2i6ApYIN9YHalFdtBcsMV8DHVzo5K_YtXv5jRmW1tooOgQRecmsHrt53Qsgt1KQ9yeX_pSaTOLlhhngU1wZ2CyeN6p_Yw2q04fQor29hVBFa7xonG6GWE3cq6rnDpYQ',
  p: '9507DcF7VAXR9yBCIH-JgoL6yG_EpSlqhQIiKDHA6HSkJ66nMngKTiCVv7f0eS1g1PB9qfxO6izQHVwuGly83kfQpi00J3lrusaeeb05ervYZTmKzPY145qxm3jgxMuWMMB8QmFrcvrMZ_U_0JQLp0jh5m6DT-IACpGY7zgBmXk',
  q: 'xPXqdfAMxOogvRTYTwxMcMUHyy3xVfzcKb7rDm-VxS-6MYmp3m75-RlkMYiJUhIBUCW0PoykRIJXIRz2sWOU53MJakeW8EFGIgPSwNXh32JkFeo_kK1wn_HFB1lH5M7WgGRhXWXNMGhBBr4uJryiN_gJelju-oBpp6FbakKVMN8',
  dp: '36BMmRvIehXXjsy_bAJC-m-4dhUbD97bqMxIdOyaQFY3eu8taVMoW27qT3-fd2EYNrgLhd2sl6lpO1ro-D4RBN7u_WWN2Ki8Nq7yqRfQNZw4zxKs3HbwLGKlTLhapuEG_3iXwIujMvB2ctz3iTRrYeVcv3PHe_mr99-Os11tdGE',
  dq: 'MO1FyPZQtbnTWCUNdtV_R6QqQ3auNMYTius6SOO_OLSadCPWZsL6pb6A_S0Fr7V5TgePttoJFFuseTVQstAh9TzGYfhWrmgIm_qHKA_5hBxU8Hy4PaBYEeNlJmYvTc9zyYEmDqVzS0sanCoyHL1PLsgW0qW099VeaZ3Tr5nKpdE',
  qi: 'Pb4HvUPpnXqfLNXENPfhl7vOIutIzt1pOkTuxlw3JrKvBrwbHeuwqMcAA13np4ooRQjBkzti8UEe-cV88WJIReEfxRvKF1btsfB72EC7wXSZpIGjr6ugaW0TQkJEMsqux009SWZMwtxFgK14EQqh9NZnxEMChJfDO7b2pBDYK94',
}

export const DEVICE_KEY_B: JsonWebKey = {
  kty: 'RSA',
  n: 'xVtra0CGmWVKuGMiHO2gLGYIkbRxNr72Wm5LjD3c2UqbJXCszxmizm8pojuMFD7OS-aAcy56MlB6kYbvCoqh58krjMX5ahHfuHCklEGiN4kB-KiVDrbf_2-zO7dJUh5nZFYKqluwGkZT8nRnDzqlK8IL3f1w_QSurN69pCgEkMHq3AW8y5wsdoyW2kkT0d2KCEob2BhwPpoKn7GkZUovK72qmVNZtSOpxLjBNyY_HEyX8BizcqgOUmzR1NoHHe7aFBfx3ji0uJBBeFr0YTVXtAtNpaNc16MqWmOy2cKv1tX_ALK5eNdHtfDcO5AZmb5R00G6yubF86yoECNQanp7BQ',
  e: 'AQAB',
  d: 'Lg2YMm3bOt5dIkvXwQJeVx30L_P4WzsSh6WnMXGaIIZ9T65MVQN5b0yXXYkhtfO19hYysS4OS8Fl6KGhFEenYkwaQn5MJklHeGWosgPi06y_7gOAzO81tAifvXaWwHfhzpMZaAl_PZJdsn0hM3eO5XghhsrGW_SEwkgz3qOL9S8xl7wYrCHJzUNPEfX7eTiSSH7kapH10y6BtX3IR4BuBnABlEOtGN_msd8yisL5cs6lDzP7nBf6drmDARe8_ZVvwx6NA6gyq9baFRGRAPkEb6Lqv06Qe1T0yzpV0pxoKTTa3v0IdQtbZ-ssJkJJTPjmKTlGHk2JQ5mKR75FYh6WPQ',
  p: '-mwzug0TjCmLpKEmNC9ZR9JWisomjX_qb0pONaJqHtws2txLSC9RrI-7uTD2Dd-LtfOSQvwTqgAVWTTFx-2l6HBbtvucTJGPYgeDiQ57NJ8siLyfWv51b1MmwELi-hwXJ0nq1wne8Jx8JOAAao_2NFdX8HL-yva-xEVE5ia8KbM',
  q: 'ycCpV9ybcVQQ5L5EHH82Pkaav1CySPjEYe7mW4oQzQT9Zsr0ZK0gBRymlKeq1yorvAGybzCQf7q_XLoUg2W-jRd8JfUFZITryDljh3hkGt4-IPU_RO0O3El1RptSobLTzKbUWR3V_-XWeZBzjTyId_oKG-f9jGL6R3j4Ey2hfGc',
  dp: 'wSEXl4IkNDGKR7Ick5x8n35hTfJvXytqst-8h3K1ow0s7rF8wbP0qj_DiCRxbuubhPzPLSfZRn9_92dSrUjjberRYMKVnRuZWAHxeI8Zh9DGeMH3qCacjPm05gvvnvJxDNTd72_mZuxYddvnlkdmmqFN6dvWEtPO9fFyHIl9Di8',
  dq: 'b5AqFHvZOQHTlang4CE4TZedWs20yMVHUyBYIaZnQ_fOaFkya7mQS0NcmjddMT4QkRYfJX0lanxJ9Wywizhn9n1WGWc0ZDFccIvLjc31DSZ4FKGJKwQrg4TbZP_e4auRk0ltgxoMjET8JJzMSP2AOVf63xOaEVdqLrul8nT5J2E',
  qi: 'S8N5XQW0rW5zcyHZVy83km4-n1SEry2eVqksM69M5ABWshZ3gxhOLrNuKrpIloTouryijphUJPUKBik4TqjCOPFoiBqtjYpvLq_htZh-yjMn3I1yuNkHwuwLmrBd3uYPmRe0wjksNRJBZHnP41hCFS7jAQ1LdzsPMVdHlaa62zs',
}

type DeviceJwk = {
  kty: 'RSA'
  e: string
  n: string
  kid: string
  alg: 'RS512'
}

const b64urlToBytes = (value: string | undefined): Buffer => Buffer.from(value ?? '', 'base64url')

/** The registered JWK as the Android app builds it (BcscCoreModule.kt): base64url n and e. */
export const androidShapedJwk = (key: JsonWebKey, kid: string): DeviceJwk => ({
  kty: 'RSA',
  e: key.e ?? '',
  n: key.n ?? '',
  kid,
  alg: 'RS512',
})

/** As the iOS app builds it (BcscCore.swift): standard base64, with the DER leading 0x00 kept on n. */
export const iosShapedJwk = (key: JsonWebKey, kid: string): DeviceJwk => ({
  kty: 'RSA',
  e: b64urlToBytes(key.e).toString('base64'),
  n: Buffer.concat([Buffer.from([0]), b64urlToBytes(key.n)]).toString('base64'),
  kid,
  alg: 'RS512',
})
