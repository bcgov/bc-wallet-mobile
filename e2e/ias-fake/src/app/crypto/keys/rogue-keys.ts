import type { KeyObject } from 'node:crypto'
import { generateKeyPairSync } from 'node:crypto'

type RogueKey = { kid: string; privateKey: KeyObject; publicKey: KeyObject }

// Generated, not committed: nothing about these keys needs to survive a restart.
const lazyKey = (kid: string): (() => RogueKey) => {
  let key: RogueKey | undefined
  return () => {
    if (key === undefined) {
      const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
      key = { kid, privateKey, publicKey }
    }
    return key
  }
}

const ROGUE_JWKS_KEY_ID = 'ias-fake-rogue-jwks'
const ROGUE_SIGNER_KEY_ID = 'ias-fake-rogue-signer'

/** Advertised, encrypted to and echoed, but never signs: a device that cached it can verify nothing the fake sends. */
export const rogueJwksKey = lazyKey(ROGUE_JWKS_KEY_ID)

/** Signs and is never sent: it is in no JWKS, in no registration echo, and nothing is encrypted to it. */
export const rogueSignerKey = lazyKey(ROGUE_SIGNER_KEY_ID)
