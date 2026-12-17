import pluginJs from '@eslint/js'
import importPlugin from 'eslint-plugin-import'
import jestPlugin from 'eslint-plugin-jest'
import reactPlugin from 'eslint-plugin-react'
import reactHooks from 'eslint-plugin-react-hooks'
import reactNativeA11y from 'eslint-plugin-react-native-a11y'
import tsdoc from 'eslint-plugin-tsdoc'
import globals from 'globals'
import tseslint from 'typescript-eslint'

// Device registration (#4925): the client ID and its registration access token are saved together and
// cleared together by one owner, so a save or a clear anywhere else can leave the two not matching.
const registrationOwnerMessage =
  'Read, save and clear the registration through services/device-registration, which keeps the client ID and its token together.'

const registrationOwnerImports = {
  group: ['react-native-bcsc-core'],
  importNames: ['setRegistration', 'clearRegistration'],
  message: registrationOwnerMessage,
}

// Account (#5283): the stored account is read and written through services/account and `useAccount`, so a
// storage change touches those two only.
const accountOwnerImports = {
  group: ['react-native-bcsc-core'],
  importNames: ['getAccount', 'setAccount'],
  message:
    'Read and write the account through services/account (readAccount, createAccountIfMissing, saveAccountNickname) or the useAccount hook.',
}

export default [
  {
    settings: {
      react: {
        version: 'detect',
      },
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
      ...reactHooks.configs.recommended.rules,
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
      'eslint.config.mjs',
      '.eslintrc-common.js',
      '**/.eslintrc.js',
      'scripts/make-blocks.js',
      'scripts/get-next-bump.ts',
      '**/jest.config.js',
      '**/metro.config.js',
      '.yarn/',
      'bifold/**/*',
      'android/app/scripts/**/*',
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
      'no-restricted-imports': ['error', { patterns: [registrationOwnerImports, accountOwnerImports] }],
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
  // Unawaited promises (SonarCloud): a fire-and-forget call must be marked `void` so a genuinely
  // missing `await` stands out. Type-aware, so it is scoped to src and needs the project service;
  // tests are exempt to match .sonarcloud.properties.
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}', '**/__mocks__/**'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
    },
  },
]
