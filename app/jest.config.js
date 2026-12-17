const os = require('os')

const cpus = os.availableParallelism?.() ?? os.cpus().length

module.exports = {
  preset: '@react-native/jest-preset',
  // react-native-worklets resolves NativeWorklets.native.ts under jest, which needs a
  // TurboModule that does not exist there. This resolver drops the .native variants.
  resolver: '<rootDir>/node_modules/react-native-worklets/jest/resolver.js',
  // Never resolve to 1: at maxWorkers <= 1 Jest runs in-band, holding all ~260 suites in a single
  // process whose heap only grows (~2.2GB under --coverage). CI's 3-core macOS runners made '50%'
  // resolve to exactly 1, so the run was one long-lived process. workerIdleMemoryLimit additionally
  // forces worker mode and recycles a worker once its heap exceeds the limit.
  maxWorkers: Math.max(2, Math.floor(cpus * 0.5)),
  workerIdleMemoryLimit: '512MB',
  testTimeout: 10000,
  // Clears call history before each test so suites no longer hand-roll a
  // `jest.clearAllMocks()` beforeEach. Deliberately NOT resetMocks/restoreMocks:
  // those strip implementations, which would wipe the preset mockResolvedValues
  // in the auto-applied __mocks__/react-native-bcsc-core.ts and the jestSetup factories.
  clearMocks: true,
  extensionsToTreatAsEsm: ['.ts', '.tsx'],
  setupFiles: ['<rootDir>/jestSetup.js'],
  setupFilesAfterEnv: ['@testing-library/jest-native/extend-expect', '<rootDir>/jestSetupAfterEnv.js'],
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json', 'node', 'mjs'],
  moduleNameMapper: {
    '\\.(jpg|ico|jpeg|png|gif|eot|otf|webp|svg|ttf|woff|woff2|mp4|webm|wav|mp3|m4a|aac|oga)$':
      '<rootDir>/__mocks__/file.js',
    '\\.(css|less)$': '<rootDir>/__mocks__/style.js',
    '^axios$': require.resolve('axios'),
    '^react-i18next$': '<rootDir>/__mocks__/react-i18next.ts',
    '^uuid$': require.resolve('uuid'),
    '^@bifold/core$': require.resolve('@bifold/core'),
    '@openwallet-foundation/askar-react-native': require.resolve('@openwallet-foundation/askar-react-native'),
    // ESM-only package (exports only an `import` condition) pulled in by @credo-ts/core 0.7; Jest's CJS resolver can't find it.
    '^@verifiables/request-converter$': '<rootDir>/node_modules/@verifiables/request-converter/dist/index.js',
  },
  transform: {
    '^.+\\.(js|jsx|ts|tsx|mjs)$': 'babel-jest',
  },
  transformIgnorePatterns: [
    'node_modules/(?!(.*react-native.*|@credo-ts|credo-ts-indy-vdr-proxy-client|@openid4vc|@scure|@owf|cbor-x|cbor-extract|@verifiables|@noble|@stablelib|@digitalcredentials|dcql|valibot|query-string|decode-uri-component|filter-obj|split-on-first|uuid|nanoid|@bifold|@pexip)/)',
  ],
  testRegex: '(\\.|/)(test|spec)\\.[jt]sx?$',
  testPathIgnorePatterns: ['<rootDir>/node_modules/', '<rootDir>/lib'],
  cacheDirectory: '.jest/cache',
  collectCoverageFrom: [
    'src/**/*.{ts,tsx,js,jsx}',
    '!src/**/*.d.ts',
    '!src/screens/ErrorAlertTest.tsx', // Dev QA screen — manual verification only
  ],
}
