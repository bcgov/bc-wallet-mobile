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

// Device registration (#4925): the client ID and its registration access token are saved together and
// cleared together by one owner, so a save or a clear anywhere else can leave the two not matching.
const registrationOwnerMessage =
  'Read, save and clear the registration through services/device-registration, which keeps the client ID and its token together.'

const registrationOwnerImports = {
  group: ['react-native-bcsc-core'],
  importNames: ['setRegistration', 'clearRegistration'],
  message: registrationOwnerMessage,
}

// SonarCloud runs the "Sonar way comprehensive" profile. Its TypeScript rules come from eslint-plugin-sonarjs, plus
// rules SonarJS borrows from other plugins, pinned in package.json to the versions SonarJS itself bundles.
// To update these lists, compare them with the profile's active rules (SonarCloud API:
// rules/search?qprofile=<key>&activation=true), and take each borrowed rule's ESLint name and options from
// packages/analysis/src/jsts/rules/<Sonar key>/meta.ts and config.ts in the SonarJS repo.
//
// Recommended sonarjs rules that the profile doesn't run, so they stay off here too.
const sonarjsNotInProfile = [
  'argument-type',
  'array-callback-without-return',
  'different-types-comparison',
  'function-return-type',
  'future-reserved-words',
  'in-operator-type-error',
  'inconsistent-function-call',
  'no-extra-arguments',
  'no-implicit-global',
  'no-trivial-assertions',
  'no-unused-vars',
  'null-dereference',
  'prefer-single-boolean-return',
  'updated-const-var',
]
// The profile's rules from other plugins, with Sonar's options, by Sonar rule key. Sonar wraps some of these to
// drop a few reports, so they can flag slightly more here. Left out:
// - jsx-a11y (DOM elements only), testing-library (Sonar doesn't scan tests), Vue and Angular
// - no-empty (S108), no-empty-pattern (S3799) and no-unused-expressions (S905), which run more strictly above
// - prefer-nullish-coalescing (S6606), which flags 56 places in src where Sonar flags 2
// - unicorn fixes that break on React Native: prefer-node-protocol (S7772, Metro can't resolve `node:`),
//   prefer-structured-clone (S7784) and prefer-blob-reading-methods (S7756, no such APIs in Hermes or RN's Blob),
//   prefer-top-level-await (S7785, Metro can't bundle it)
const sonarBorrowedRules = {
  // ESLint
  'constructor-super': [], // S3854
  'getter-return': [{ allowImplicit: false }], // S4275
  'max-params': [{ max: 7 }], // S107
  'new-cap': [{ newIsCap: true, capIsNew: false, properties: false }], // S2430
  'no-async-promise-executor': [], // S6544
  'no-await-in-loop': [], // S9382
  'no-caller': [], // S2685
  'no-case-declarations': [], // S6836
  'no-constant-binary-expression': [], // S6638
  'no-constructor-return': [], // S6635
  'no-dupe-class-members': [], // S1534
  'no-dupe-keys': [], // S1534
  'no-extend-native': [], // S6643
  'no-extra-bind': [], // S6637
  'no-extra-boolean-cast': [], // S6509
  'no-import-assign': [], // S6522
  'no-lone-blocks': [], // S1199
  'no-lonely-if': [], // S6660
  'no-loss-of-precision': [], // S6534
  'no-multi-str': [], // S1516
  'no-nonoctal-decimal-escape': [], // S6535
  'no-octal': [], // S1314
  'no-octal-escape': [], // S6657
  'no-proto': [], // S6654
  'no-self-assign': [], // S1656
  'no-self-compare': [], // S6679
  'no-sequences': [], // S878
  'no-sparse-arrays': [], // S4140
  'no-this-before-super': [], // S3854
  'no-throw-literal': [], // S3696
  'no-unneeded-ternary': [{ defaultAssignment: false }], // S6644
  'no-unreachable': [], // S1763
  'no-unreachable-loop': [], // S1751
  'no-unsafe-finally': [], // S1143
  'no-unsafe-negation': [], // S3812
  'no-unsafe-optional-chaining': [], // S6523
  'no-unused-private-class-members': [], // S1068
  'no-useless-call': [], // S6676
  'no-useless-constructor': [], // S6647
  'no-useless-escape': [], // S6535
  'no-useless-rename': [], // S6650
  'no-var': [], // S3504
  'prefer-object-has-own': [], // S6653
  'prefer-object-spread': [], // S6661
  'prefer-regex-literals': [], // S6325
  'prefer-spread': [], // S6666
  'use-isnan': [], // S2688
  '@typescript-eslint/await-thenable': [], // S4123
  '@typescript-eslint/default-param-last': [], // S1788
  '@typescript-eslint/no-base-to-string': [], // S6551
  '@typescript-eslint/no-confusing-non-null-assertion': [], // S6568
  '@typescript-eslint/no-duplicate-enum-values': [], // S6578
  '@typescript-eslint/no-empty-function': [{ allow: ['arrowFunctions', 'constructors', 'private-constructors'] }], // S1186
  '@typescript-eslint/no-extraneous-class': [
    { allowConstructorOnly: false, allowEmpty: false, allowStaticOnly: true, allowWithDecorator: true },
  ], // S2094
  '@typescript-eslint/no-floating-promises': [], // S9383. Mark a fire-and-forget call `void` so a missing `await` stands out
  '@typescript-eslint/no-misused-new': [], // S4124
  '@typescript-eslint/no-misused-promises': [
    { checksVoidReturn: { attributes: false, arguments: false, properties: false } },
  ], // S6544
  '@typescript-eslint/no-mixed-enums': [], // S6583
  '@typescript-eslint/no-redundant-type-constituents': [], // S6571
  '@typescript-eslint/no-unnecessary-type-constraint': [], // S6569
  '@typescript-eslint/prefer-as-const': [], // S6590
  '@typescript-eslint/prefer-enum-initializers': [], // S6572
  '@typescript-eslint/prefer-for-of': [], // S4138
  '@typescript-eslint/prefer-function-type': [], // S6598
  '@typescript-eslint/prefer-literal-enum-member': [{ allowBitwiseExpressions: false }], // S6550
  '@typescript-eslint/prefer-namespace-keyword': [], // S4156
  '@typescript-eslint/prefer-optional-chain': [], // S6582
  '@typescript-eslint/prefer-promise-reject-errors': [{ allowThrowingAny: true, allowThrowingUnknown: true }], // S6671
  '@typescript-eslint/prefer-readonly': [], // S2933
  '@typescript-eslint/prefer-return-this-type': [], // S6565
  '@typescript-eslint/prefer-string-starts-ends-with': [], // S6557
  '@typescript-eslint/require-await': [], // S7503
  'react/button-has-type': [], // S9011
  'react/default-props-match-prop-types': [], // S6775
  'react/hook-use-state': [{ allowDestructuredState: true }], // S6754
  'react/jsx-child-element-spacing': [], // S6772
  'react/jsx-key': [], // S6477
  'react/jsx-no-duplicate-props': [], // S1534
  'react/jsx-no-comment-textnodes': [], // S6438
  'react/jsx-no-constructed-context-values': [], // S6481
  'react/jsx-no-useless-fragment': [{ allowExpressions: true }], // S6749
  'react/jsx-pascal-case': [], // S6770
  'react/no-access-state-in-setstate': [], // S6756
  'react/no-array-index-key': [], // S6479
  'react/no-children-prop': [], // S6748
  'react/no-danger-with-children': [], // S6761
  'react/no-deprecated': [], // S6957
  'react/no-direct-mutation-state': [], // S6746
  'react/no-find-dom-node': [], // S6788
  'react/no-is-mounted': [], // S6789
  'react/no-redundant-should-component-update': [], // S6763
  'react/no-render-return-value': [], // S6750
  'react/no-string-refs': [], // S6790
  'react/no-this-in-sfc': [], // S6757
  'react/no-unknown-property': [], // S6747
  'react/no-unsafe': [{ checkAliases: true }], // S6791
  'react/no-unstable-nested-components': [{ allowAsProps: false, propNamePattern: '{render*,*Enhancer,*Renderer}' }], // S6478
  'react/no-unused-class-component-methods': [], // S6441
  'react/no-unused-prop-types': [], // S6767
  'react/require-render-return': [], // S6435
  'import/no-absolute-path': [], // S6859
  'import/no-duplicates': [], // S3863
  'import/no-mutable-exports': [], // S6861
  'import/no-self-import': [], // S7060
  'promise/no-nesting': [], // S9381
  'unicorn/catch-error-name': [
    {
      ignore: [
        '^(e|ex)$',
        '[eE][xX][cC][eE][pP][tT][iI][oO][nN]$',
        '[eE][rR][rR]$',
        '^_',
        String.raw`^\w\$\d+$`,
        '^[cC][aA][uU][sS][eE]$',
        '^[rR][eE][aA][sS][oO][nN]$',
      ],
    },
  ], // S7718
  'unicorn/consistent-date-clone': [], // S7719
  'unicorn/consistent-empty-array-spread': [], // S7720
  'unicorn/consistent-function-scoping': [{ checkArrowFunctions: false }], // S7721
  'unicorn/dom-node-dataset': [], // S7761
  'unicorn/error-message': [], // S7722
  'unicorn/new-for-builtins': [], // S7723
  'unicorn/no-abusive-eslint-disable': [], // S7724
  'unicorn/no-accessor-recursion': [], // S7725
  'unicorn/no-anonymous-default-export': [], // S7726
  'unicorn/no-array-callback-reference': [], // S7727
  'unicorn/no-array-method-this-argument': [], // S7729
  'unicorn/no-instanceof-builtins': [], // S7732
  'unicorn/no-invalid-fetch-options': [], // S7733
  'unicorn/no-named-default': [], // S7734
  'unicorn/no-negation-in-equality-check': [], // S7736
  'unicorn/no-object-as-default-parameter': [], // S7737
  'unicorn/no-single-promise-in-promise-methods': [], // S7738
  'unicorn/no-thenable': [], // S7739
  'unicorn/no-this-assignment': [], // S7740
  'unicorn/no-typeof-undefined': [], // S7741
  'unicorn/no-unnecessary-polyfills': [], // S7742
  'unicorn/no-unreadable-iife': [], // S7743
  'unicorn/no-useless-fallback-in-spread': [], // S7744
  'unicorn/no-useless-length-check': [], // S7745
  'unicorn/no-useless-promise-resolve-reject': [], // S7746
  'unicorn/no-useless-spread': [], // S7747
  'unicorn/numeric-separators-style': [{ onlyIfContainsSeparator: true, number: { minimumDigits: 0, groupLength: 3 } }], // S7749
  'unicorn/prefer-array-find': [], // S7750
  'unicorn/prefer-array-flat': [], // S7751
  'unicorn/prefer-array-flat-map': [], // S7752
  'unicorn/prefer-array-index-of': [], // S7753
  'unicorn/prefer-array-some': [], // S7754
  'unicorn/prefer-at': [], // S7755
  'unicorn/prefer-class-fields': [], // S7757
  'unicorn/prefer-code-point': [], // S7758
  'unicorn/prefer-date-now': [], // S7759
  'unicorn/prefer-default-parameters': [], // S7760
  'unicorn/prefer-dom-node-remove': [], // S7762
  'unicorn/prefer-export-from': [], // S7763
  'unicorn/prefer-includes': [], // S7765
  'unicorn/prefer-math-min-max': [], // S7766
  'unicorn/prefer-math-trunc': [], // S7767
  'unicorn/prefer-modern-dom-apis': [], // S7768
  'unicorn/prefer-modern-math-apis': [], // S7769
  'unicorn/prefer-native-coercion-functions': [], // S7770
  'unicorn/prefer-negative-index': [], // S7771
  'unicorn/prefer-number-properties': [], // S7773
  'unicorn/prefer-prototype-methods': [], // S7774
  'unicorn/prefer-set-has': [], // S7776
  'unicorn/prefer-set-size': [], // S7777
  'unicorn/prefer-single-call': [], // S7778
  'unicorn/prefer-string-raw': [], // S7780
  'unicorn/prefer-string-replace-all': [], // S7781
  'unicorn/prefer-string-trim-start-end': [], // S7783
  'unicorn/prefer-type-error': [], // S7786
  'unicorn/require-module-specifiers': [], // S7787
}
// Rules that existing code still breaks are warnings, so nobody has to fix old code to get a PR through.
// Every other rule is an error, so those issues can't come back. Once a rule here reaches zero warnings,
// take it off the list.
const sonarWarnOnly = [
  '@typescript-eslint/await-thenable',
  '@typescript-eslint/no-base-to-string',
  '@typescript-eslint/no-redundant-type-constituents',
  '@typescript-eslint/prefer-literal-enum-member',
  '@typescript-eslint/prefer-optional-chain',
  '@typescript-eslint/prefer-readonly',
  '@typescript-eslint/require-await',
  'no-await-in-loop',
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
const sonarSeverity = (name) => (sonarWarnOnly.includes(name) ? 'warn' : 'error')
const sonarRules = {
  ...Object.fromEntries(
    Object.entries(sonarjs.configs.recommended.rules).map(([name, level]) => [
      name,
      level === 'off' ? 'off' : sonarSeverity(name),
    ])
  ),
  ...Object.fromEntries(sonarjsNotInProfile.map((rule) => [`sonarjs/${rule}`, 'off'])),
  ...Object.fromEntries(
    Object.entries(sonarBorrowedRules).map(([name, options]) => [name, [sonarSeverity(name), ...options]])
  ),
}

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
      'no-restricted-imports': ['error', { patterns: [registrationOwnerImports] }],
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
  // SonarCloud's rules, run here so they show in the editor and in `yarn lint` before a PR gets them as
  // Sonar comments. Type-aware, so it is scoped to src and needs the project service. The ignores match
  // sonar.exclusions in .sonarcloud.properties.
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.{ts,tsx}',
      '**/__mocks__/**',
      '**/__tests__/**',
      '**/*TourSteps.tsx',
      '**/localization/**/index.ts',
    ],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { sonarjs, promise: promisePlugin, unicorn },
    rules: sonarRules,
  },
]
