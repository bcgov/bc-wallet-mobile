import pluginJs from '@eslint/js'
import importPlugin from 'eslint-plugin-import'
import jestPlugin from 'eslint-plugin-jest'
import promisePlugin from 'eslint-plugin-promise'
import reactPlugin from 'eslint-plugin-react'
import reactHooks from 'eslint-plugin-react-hooks'
import reactNativeA11y from 'eslint-plugin-react-native-a11y'
import sonarjs from 'eslint-plugin-sonarjs'
import tsdoc from 'eslint-plugin-tsdoc'
import unicorn from 'eslint-plugin-unicorn'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import { reactNativeUnsafe, sonarRules } from '../eslint-sonar.mjs'

// Device registration (#4925): the client ID and its registration access token are saved together and
// cleared together by one owner, so a save or a clear anywhere else can leave the two not matching.
const registrationOwnerMessage =
  'Read, save and clear the registration through services/device-registration, which keeps the client ID and its token together.'

const registrationOwnerImports = {
  group: ['react-native-bcsc-core'],
  importNames: ['setRegistration', 'clearRegistration'],
  message: registrationOwnerMessage,
}

// Account (#5283): the stored account is read through `readAccount` in services/account and written through
// `useAccount`, so a storage change touches those two only.
const accountOwnerImports = {
  group: ['react-native-bcsc-core'],
  importNames: ['getAccount', 'setAccount'],
  message: 'Read the account through readAccount in services/account, and write it through the useAccount hook.',
}

// App security: reading or saving the security method on its own goes through `useAppSecurity` only, so a storage
// change touches that hook. Unlock loads it with the rest of the account record, which `services/account` owns.
const appSecurityOwnerImports = {
  group: ['react-native-bcsc-core'],
  importNames: ['getAccountSecurityMethod', 'setAccountSecurityMethod'],
  message: 'Read and save the security method through the useAppSecurity hook.',
}

// Tokens: reading, saving or deleting the refresh and access tokens goes through services/token-storage only, so a
// storage change touches that module. Hooks reach it through `useTokens`, which keeps every other copy in step.
const tokenOwnerImports = {
  group: ['react-native-bcsc-core'],
  importNames: ['getToken', 'getTokenWithDiagnostics', 'setToken', 'deleteToken'],
  message:
    'Read, save and clear the tokens through the useTokens hook, or services/token-storage where no hook can run.',
}

const sonarPlugins = {
  sonarjs,
  unicorn,
  promise: promisePlugin,
  import: importPlugin,
  react: reactPlugin,
  '@typescript-eslint': tseslint.plugin,
}
const sonarTs = { language: 'ts', plugins: sonarPlugins, typed: true, off: reactNativeUnsafe }
// Rules existing code still breaks, in src and outside it. See sonarRules in ../eslint-sonar.mjs
const sonarWarnOnly = [
  '@typescript-eslint/await-thenable',
  '@typescript-eslint/no-base-to-string',
  '@typescript-eslint/no-redundant-type-constituents',
  '@typescript-eslint/prefer-literal-enum-member',
  '@typescript-eslint/prefer-optional-chain',
  '@typescript-eslint/prefer-readonly',
  '@typescript-eslint/require-await',
  'react/hook-use-state',
  'react/jsx-no-useless-fragment',
  'react/jsx-pascal-case',
  'react/no-array-index-key',
  'react/no-unstable-nested-components',
  'react/no-unused-prop-types',
  'sonarjs/cognitive-complexity',
  'sonarjs/deprecation',
  'sonarjs/fixme-tag',
  'sonarjs/max-switch-cases',
  'sonarjs/no-invariant-returns',
  'sonarjs/no-misleading-array-reverse',
  'sonarjs/no-nested-conditional',
  'sonarjs/no-nested-template-literals',
  'sonarjs/no-redundant-optional',
  'sonarjs/no-try-promise',
  'sonarjs/no-undefined-argument',
  'sonarjs/prefer-read-only-props',
  'sonarjs/super-linear-regex',
  'sonarjs/todo-tag',
  'unicorn/new-for-builtins',
  'unicorn/no-array-callback-reference',
  'unicorn/no-named-default',
  'unicorn/no-typeof-undefined',
  'unicorn/prefer-array-find',
  'unicorn/prefer-at',
  'unicorn/prefer-code-point',
  'unicorn/prefer-export-from',
  'unicorn/prefer-single-call',
  'unicorn/prefer-string-replace-all',
  'unicorn/prefer-type-error',
]
const sonarWarnOnlyOutsideSrc = [
  '@typescript-eslint/no-floating-promises',
  '@typescript-eslint/prefer-readonly',
  'sonarjs/no-selector-parameter',
  'sonarjs/todo-tag',
  'unicorn/no-array-callback-reference',
  'unicorn/no-typeof-undefined',
  'unicorn/no-useless-fallback-in-spread',
  'unicorn/prefer-node-protocol',
  'unicorn/prefer-string-raw',
  'unicorn/prefer-string-replace-all',
]
// Files .sonarcloud.properties keeps out of analysis
const sonarExclusions = [
  '**/*.test.{ts,tsx}',
  '**/__mocks__/**',
  '**/__tests__/**',
  '**/*TourSteps.tsx',
  '**/localization/**/index.ts',
]

export default [
  {
    settings: {
      react: {
        version: 'detect',
      },
      // Lets import/* rules follow the `@/` paths and .ts files
      'import/resolver': { typescript: { project: `${import.meta.dirname}/tsconfig.json` } },
    },
  },
  { files: ['**/*.{js,mjs,cjs,ts,jsx,tsx}'] },
  { files: ['**/*.js'], languageOptions: { sourceType: 'commonjs' } },
  { languageOptions: { globals: globals.node } },
  pluginJs.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: {
      import: importPlugin,
    },
  },
  {
    plugins: {
      'react-hooks': reactHooks,
    },
  },
  {
    files: ['**/*.{js,mjs,cjs,jsx,mjsx,ts,tsx,mtsx}'],
    ...reactPlugin.configs.flat.recommended,
    languageOptions: {
      ...reactPlugin.configs.flat.recommended.languageOptions,
      globals: {
        ...globals.node,
      },
    },
    plugins: {
      ...reactPlugin.configs.flat.recommended.plugins,
      'react-native-a11y': reactNativeA11y,
    },
    rules: {
      ...reactPlugin.configs.flat.recommended.rules,
      'react-native-a11y/has-accessibility-props': 'error',
      'react-native-a11y/has-valid-accessibility-role': 'error',
      'react-native-a11y/has-valid-accessibility-descriptors': 'error',
      'react-native-a11y/has-valid-accessibility-actions': 'error',
      'react-native-a11y/has-valid-accessibility-state': 'error',
      'react-native-a11y/has-valid-accessibility-value': 'error',
      'react-native-a11y/has-valid-important-for-accessibility': 'error',
      'react-native-a11y/no-nested-touchables': 'error',
      'no-console': 'error',
      curly: ['error', 'all'],
      'react/react-in-jsx-scope': 'off',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/ban-ts-comment': 'warn',
      '@typescript-eslint/no-unused-expressions': ['error', { allowShortCircuit: true }],
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { tsdoc },
    rules: { 'tsdoc/syntax': 'error' },
  },
  {
    ignores: [
      'commitlint.config.js',
      '.eslintrc-common.js',
      '**/.eslintrc.js',
      'scripts/make-blocks.js',
      'scripts/get-next-bump.ts',
      '.yarn/',
      'bifold/**/*',
      'coverage/',
    ],
  },
  {
    files: ['**/*.test.{js,mjs,cjs,jsx,mjsx,ts,tsx,mtsx}', '**/__mocks__/*.{js,mjs,cjs,jsx,mjsx,ts,tsx,mtsx}'], // Adjust the pattern to match your test files
    plugins: {
      jest: jestPlugin,
    },
    languageOptions: {
      globals: {
        'jest/globals': true,
      },
    },
    rules: {
      'jest/no-disabled-tests': 'warn',
      'jest/no-focused-tests': 'error',
      'jest/no-identical-title': 'error',
      'jest/prefer-to-have-length': 'warn',
      'jest/valid-expect': 'error',
    },
  },
  // testID single source of truth: keys come from src/test-ids/registry.ts, which the e2e suite
  // compiles against too. `files` lists the directories migrated so far and grows one slice per PR,
  // so unmigrated areas stay green while migrated ones cannot regress. Tests are exempt on purpose:
  // asserting the literal id string is what proves the emitted ids never moved.
  {
    files: ['src/**'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          // Two paths: the argument itself, and one wrapped in a ternary / `??` / `||` — otherwise
          // `testIdWithKey(a ? 'X' : 'Y')` slips through. Deliberately NOT a plain descendant selector:
          // that would flag the `''` in `title.replaceAll(/\s+/g, '')` inside a legitimate stem template.
          selector:
            "CallExpression[callee.name='testIdWithKey'] > :matches(Literal, TemplateLiteral[expressions.length=0])," +
            "CallExpression[callee.name='testIdWithKey'] > :matches(ConditionalExpression, LogicalExpression) :matches(Literal, TemplateLiteral[expressions.length=0])",
          message: 'Pass a key from src/test-ids/registry.ts to testIdWithKey, not a string literal.',
        },
        {
          selector: "JSXAttribute[name.name='testIDKey'] :matches(Literal, TemplateLiteral[expressions.length=0])",
          message: 'Pass a key from src/test-ids/registry.ts to testIDKey, not a string literal.',
        },
        // Large OS font sizes (#4401): the theme caps text at `maxFontSizeMultiplier` (2x), but TextInput
        // and Animated.Text only honour the cap when the prop is passed explicitly, so require it.
        {
          selector:
            "JSXOpeningElement[name.name='TextInput']:not(:has(JSXAttribute[name.name='maxFontSizeMultiplier']))",
          message: 'Pass maxFontSizeMultiplier (from useTheme()) to TextInput so large OS font sizes stay capped.',
        },
        {
          selector:
            "JSXOpeningElement[name.object.name='Animated'][name.property.name='Text']:not(:has(JSXAttribute[name.name='maxFontSizeMultiplier']))",
          message: 'Pass maxFontSizeMultiplier (from useTheme()) to Animated.Text so large OS font sizes stay capped.',
        },
        // Device registration (#4925): the registration access token is not a token to read, set or delete
        // on its own, apart from its client ID.
        {
          selector:
            "CallExpression[callee.name=/^(getToken|getTokenWithDiagnostics|setToken|deleteToken)$/] > MemberExpression[object.name='TokenType'][property.name='Registration']",
          message: registrationOwnerMessage,
        },
      ],
      'no-restricted-imports': [
        'error',
        { patterns: [registrationOwnerImports, accountOwnerImports, appSecurityOwnerImports, tokenOwnerImports] },
      ],
    },
  },
  {
    files: ['src/bcsc-theme/**'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      // Replaces the src-wide rule above for these files, so it repeats the registration imports
      'no-restricted-imports': [
        'error',
        {
          // `paths` keeps one entry per module, so a second entry for a module silently replaces the first.
          // A module banned more than once goes here, in `patterns`.
          patterns: [
            registrationOwnerImports,
            accountOwnerImports,
            appSecurityOwnerImports,
            tokenOwnerImports,
            // PIN lockout (#4423): wrong PINs are counted in TypeScript, so a PIN checked anywhere but
            // the lockout service is a guess that never counts towards a lock.
            {
              group: ['react-native-bcsc-core'],
              importNames: ['verifyPIN'],
              message:
                'Check PINs with verifyPinWithLockout (features/auth/services/pin-lockout-service) so the attempt is counted.',
            },
            // Device assertions are built in TypeScript; the native builders remain only for a device comparison.
            {
              group: ['react-native-bcsc-core'],
              importNames: ['createQuickLoginJWT', 'signPairingCode'],
              message:
                'Use createQuickLoginToken or createPairingAssertion (bcsc-theme/utils/device-assertions); native code only signs and encrypts.',
            },
            // The registration body is built in TypeScript; the native builder remains only for a device comparison.
            {
              group: ['react-native-bcsc-core'],
              importNames: ['getDynamicClientRegistrationBody'],
              message:
                'Use createRegistrationBody or createRegistrationUpdateBody (bcsc-theme/utils/registration-body); native code only provides the device key.',
            },
          ],
          paths: [
            // Large OS font sizes (#4401): a raw react-native Text scales without limit (3.57x on iOS).
            // Bifold's ThemedText applies the theme's cap, so BCSC screens use it exclusively.
            {
              name: 'react-native',
              importNames: ['Text'],
              message: "Use ThemedText from '@bifold/core' so the theme's font-scale cap applies.",
            },
          ],
        },
      ],
    },
  },
  // Node scripts and tool configs, which are CommonJS and log to the console
  {
    files: ['jest.config.js', 'metro.config.js', 'scripts/**', 'android/app/scripts/**'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
      'no-console': 'off',
    },
  },
  // SonarCloud's rules (../eslint-sonar.mjs), run here so they show in the editor and in `yarn lint` before a PR
  // gets them as Sonar comments. TypeScript gets type information from the project service.
  {
    files: ['**/*.{ts,tsx}'],
    ignores: sonarExclusions,
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { sonarjs, promise: promisePlugin, unicorn },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: sonarExclusions,
    rules: sonarRules({ ...sonarTs, warnOnly: sonarWarnOnly }),
  },
  {
    files: ['*.{ts,tsx}'],
    ignores: sonarExclusions,
    rules: sonarRules({ ...sonarTs, warnOnly: sonarWarnOnlyOutsideSrc }),
  },
  {
    files: ['**/*.{js,mjs,cjs,jsx}'],
    ignores: sonarExclusions,
    plugins: { sonarjs, promise: promisePlugin, unicorn },
    rules: sonarRules({ language: 'js', plugins: sonarPlugins, typed: false, warnOnly: sonarWarnOnlyOutsideSrc }),
  },
  // Its existing exclusionList still breaks this rule
  { files: ['metro.config.js'], rules: { 'no-useless-escape': 'warn' } },
  // The JavaScript that ships in the bundle, where Node-only fixes break
  {
    files: ['index.js', 'shims/**'],
    rules: Object.fromEntries(reactNativeUnsafe.map((name) => [name, 'off'])),
  },
]
