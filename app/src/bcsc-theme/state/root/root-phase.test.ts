import { getRootPhase, RootPhase, RootPhaseFacts } from './root-phase'

// Ready, with an account, unlocked and nothing else going on: Home
const facts = (overrides: Partial<RootPhaseFacts> = {}): RootPhaseFacts => ({
  appReady: true,
  awaitingStatus: false,
  updateRequired: false,
  hasAccount: true,
  registrationLost: false,
  didAuthenticate: true,
  showVerifyStack: false,
  ...overrides,
})

describe('getRootPhase', () => {
  it.each<[string, Partial<RootPhaseFacts>, RootPhase]>([
    ['loading until the app is ready', { appReady: false }, RootPhase.Loading],
    ['loading until the IAS status it waits on is known', { awaitingStatus: true }, RootPhase.Loading],
    ['update when a signed-in user needs an update', { updateRequired: true }, RootPhase.Update],
    ['onboarding when there is no account', { hasAccount: false, didAuthenticate: false }, RootPhase.Onboarding],
    ['auth when there is an account and the app is locked', { didAuthenticate: false }, RootPhase.Auth],
    ['recovery when session recovery is required', { sessionRecoveryRequired: true }, RootPhase.Recovery],
    ['recovery when an unlocked phone has lost its registration', { registrationLost: true }, RootPhase.Recovery],
    ['verify when unlocked and the verify journey is due', { showVerifyStack: true }, RootPhase.Verify],
    ['main when unlocked and the verify journey is not due', {}, RootPhase.Main],
    ['main when session recovery is not required', { sessionRecoveryRequired: false }, RootPhase.Main],
  ])('is %s', (_name, overrides, expectedPhase) => {
    expect(getRootPhase(facts(overrides))).toBe(expectedPhase)
  })

  // The order of precedence: each phase wins over every phase listed after it
  const everythingAtOnce: Partial<RootPhaseFacts> = {
    appReady: false,
    awaitingStatus: true,
    updateRequired: true,
    hasAccount: false,
    registrationLost: true,
    didAuthenticate: false,
    sessionRecoveryRequired: true,
    showVerifyStack: true,
  }

  it.each<[string, Partial<RootPhaseFacts>, RootPhase]>([
    ['loading over every other phase', {}, RootPhase.Loading],
    [
      'a required update over onboarding, a lost registration, a lock, recovery and the verify journey',
      { appReady: true, awaitingStatus: false },
      RootPhase.Update,
    ],
    [
      'onboarding over a lost registration, a lock, recovery and the verify journey',
      { appReady: true, awaitingStatus: false, updateRequired: false },
      RootPhase.Onboarding,
    ],
    [
      // The PIN is lost with the registration, so a lock in front of the reset could never be opened
      'recovery from a lost registration over a lock and the verify journey',
      { appReady: true, awaitingStatus: false, updateRequired: false, hasAccount: true },
      RootPhase.Recovery,
    ],
    [
      'auth over session recovery and the verify journey',
      { appReady: true, awaitingStatus: false, updateRequired: false, hasAccount: true, registrationLost: false },
      RootPhase.Auth,
    ],
    [
      // Recovery must win: the verify stack starts on the session recovery screen while it is required
      'recovery over the verify journey',
      {
        appReady: true,
        awaitingStatus: false,
        updateRequired: false,
        hasAccount: true,
        registrationLost: false,
        didAuthenticate: true,
      },
      RootPhase.Recovery,
    ],
  ])('puts %s', (_name, overrides, expectedPhase) => {
    expect(getRootPhase(facts({ ...everythingAtOnce, ...overrides }))).toBe(expectedPhase)
  })
})
