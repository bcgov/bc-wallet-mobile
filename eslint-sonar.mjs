// SonarCloud's "Sonar way comprehensive" profile as ESLint rules, shared by the app, bcsc-core, e2e and scripts
// configs so Sonar's issues show in the editor and in `yarn lint`. Its rules come from eslint-plugin-sonarjs, plus
// rules SonarJS borrows from other plugins, pinned in each package.json to the versions SonarJS itself bundles.
// No imports, so e2e (its own Yarn project) can use it: each config passes in the plugins it has.
//
// To update these lists, compare them with the profile's active rules (SonarCloud API:
// rules/search?qprofile=<key>&activation=true, one profile per language), and take each borrowed rule's ESLint
// name and options from packages/analysis/src/jsts/rules/<Sonar key>/meta.ts and config.ts in the SonarJS repo.

// Recommended sonarjs rules that each language's profile doesn't run
const sonarjsNotInProfile = {
  ts: [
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
  ],
  js: [
    'no-duplicate-in-composite',
    'no-duplicate-test-title',
    'no-fixed-wait-in-tests',
    'no-redundant-optional',
    'no-undefined-argument',
    'no-useless-intersection',
    'parameterized-tests',
    'prefer-read-only-props',
    'prefer-specific-assertions',
    'prefer-type-guard',
    'public-static-readonly',
    'redundant-type-aliases',
    'use-type-alias',
  ],
}

// The profile's rules from other plugins, with Sonar's options, by Sonar rule key. Sonar wraps some of these to
// drop a few reports, so they can flag slightly more here. Left out:
// - jsx-a11y (DOM elements only), testing-library (Sonar doesn't scan tests), Vue and Angular
// - no-empty (S108), no-empty-pattern (S3799) and no-unused-expressions (S905), which the recommended configs
//   already run more strictly
// - prefer-nullish-coalescing (S6606), which flags 56 places in app/src where Sonar flags 2
const borrowedRules = {
  'constructor-super': [], // S3854
  'getter-return': [{ allowImplicit: false }], // S4275
  'max-params': [{ max: 7 }], // S107
  'new-cap': [{ newIsCap: true, capIsNew: false, properties: false }], // S2430
  'no-async-promise-executor': [], // S6544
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
  '@typescript-eslint/no-empty-function': [{ allow: ['arrowFunctions', 'constructors', 'private-constructors'] }], // S1186
  '@typescript-eslint/no-extraneous-class': [
    { allowConstructorOnly: false, allowEmpty: false, allowStaticOnly: true, allowWithDecorator: true },
  ], // S2094
  '@typescript-eslint/no-floating-promises': [], // S9383. Mark a fire-and-forget call `void` so a missing `await` stands out
  '@typescript-eslint/no-misused-promises': [
    { checksVoidReturn: { attributes: false, arguments: false, properties: false } },
  ], // S6544
  '@typescript-eslint/prefer-for-of': [], // S4138
  '@typescript-eslint/prefer-optional-chain': [], // S6582
  '@typescript-eslint/prefer-promise-reject-errors': [{ allowThrowingAny: true, allowThrowingUnknown: true }], // S6671
  '@typescript-eslint/prefer-string-starts-ends-with': [], // S6557
  'import/no-absolute-path': [], // S6859
  'import/no-duplicates': [], // S3863
  'import/no-mutable-exports': [], // S6861
  'import/no-self-import': [], // S7060
  'promise/no-nesting': [], // S9381
  'react/button-has-type': [], // S9011
  'react/default-props-match-prop-types': [], // S6775
  'react/hook-use-state': [{ allowDestructuredState: true }], // S6754
  'react/jsx-child-element-spacing': [], // S6772
  'react/jsx-key': [], // S6477
  'react/jsx-no-comment-textnodes': [], // S6438
  'react/jsx-no-constructed-context-values': [], // S6481
  'react/jsx-no-duplicate-props': [], // S1534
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
  'unicorn/prefer-blob-reading-methods': [], // S7756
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
  'unicorn/prefer-node-protocol': [], // S7772
  'unicorn/prefer-number-properties': [], // S7773
  'unicorn/prefer-prototype-methods': [], // S7774
  'unicorn/prefer-set-has': [], // S7776
  'unicorn/prefer-set-size': [], // S7777
  'unicorn/prefer-single-call': [], // S7778
  'unicorn/prefer-string-raw': [], // S7780
  'unicorn/prefer-string-replace-all': [], // S7781
  'unicorn/prefer-string-trim-start-end': [], // S7783
  'unicorn/prefer-structured-clone': [], // S7784
  'unicorn/prefer-top-level-await': [], // S7785
  'unicorn/prefer-type-error': [], // S7786
  'unicorn/require-module-specifiers': [], // S7787
}
const borrowedTsOnly = {
  'no-sparse-arrays': [], // S4140
  '@typescript-eslint/no-confusing-non-null-assertion': [], // S6568
  '@typescript-eslint/no-duplicate-enum-values': [], // S6578
  '@typescript-eslint/no-misused-new': [], // S4124
  '@typescript-eslint/no-mixed-enums': [], // S6583
  '@typescript-eslint/no-redundant-type-constituents': [], // S6571
  '@typescript-eslint/no-unnecessary-type-constraint': [], // S6569
  '@typescript-eslint/prefer-as-const': [], // S6590
  '@typescript-eslint/prefer-enum-initializers': [], // S6572
  '@typescript-eslint/prefer-function-type': [], // S6598
  '@typescript-eslint/prefer-literal-enum-member': [{ allowBitwiseExpressions: false }], // S6550
  '@typescript-eslint/prefer-namespace-keyword': [], // S4156
  '@typescript-eslint/prefer-readonly': [], // S2933
  '@typescript-eslint/prefer-return-this-type': [], // S6565
  '@typescript-eslint/require-await': [], // S7503
}
const borrowedJsOnly = {
  'no-dupe-args': [], // S1536
  'no-new-native-nonconstructor': [], // S3834
  'no-redeclare': [{ builtinGlobals: false }], // S2814
  'no-setter-return': [], // S2432
  'no-undef-init': [], // S6645
  'no-unmodified-loop-condition': [], // S2189
  'no-with': [], // S1321
  'valid-typeof': [], // S4125
}

// unicorn fixes that break on React Native: Metro can't resolve `node:` (S7772) or bundle top-level await (S7785),
// and Hermes and RN's Blob have no structuredClone (S7784) or blob.text() (S7756)
export const reactNativeUnsafe = [
  'unicorn/prefer-blob-reading-methods',
  'unicorn/prefer-node-protocol',
  'unicorn/prefer-structured-clone',
  'unicorn/prefer-top-level-await',
]

/**
 * The profile's rules for one language, as an ESLint `rules` object.
 *
 * @param options.language - `ts` or `js`, the Sonar profile to follow
 * @param options.plugins - the plugins the config registers, by prefix. Borrowed rules from any other plugin are
 *   skipped, and `sonarjs` is required
 * @param options.typed - whether the files have type information. Without it, rules that need it are skipped
 * @param options.warnOnly - rules existing code still breaks, reported as warnings so nobody has to fix old code to
 *   get a PR through. Every other rule is an error, so those issues can't come back. Once a rule here reaches zero
 *   warnings, take it off the list
 * @param options.off - rules to leave out for this code
 */
export function sonarRules({ language, plugins, typed, warnOnly = [], off = [] }) {
  const severity = (name) => (warnOnly.includes(name) ? 'warn' : 'error')
  const find = (name) => {
    const slash = name.lastIndexOf('/')
    if (slash === -1) {
      return { meta: {} }
    }
    return plugins[name.slice(0, slash)]?.rules[name.slice(slash + 1)]
  }
  const borrowed = { ...borrowedRules, ...(language === 'ts' ? borrowedTsOnly : borrowedJsOnly) }
  const rules = {
    ...Object.fromEntries(
      Object.entries(plugins.sonarjs.configs.recommended.rules).map(([name, level]) => [
        name,
        level === 'off' ? 'off' : severity(name),
      ])
    ),
    ...Object.fromEntries(sonarjsNotInProfile[language].map((rule) => [`sonarjs/${rule}`, 'off'])),
  }
  for (const [name, options] of Object.entries(borrowed)) {
    const rule = find(name)
    if (rule && (typed || !rule.meta?.docs?.requiresTypeChecking)) {
      rules[name] = [severity(name), ...options]
    }
  }
  for (const name of off) {
    rules[name] = 'off'
  }
  return rules
}
