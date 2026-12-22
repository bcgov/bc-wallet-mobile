import eslint from '@eslint/js'
import importPlugin from 'eslint-plugin-import'
import promise from 'eslint-plugin-promise'
import sonarjs from 'eslint-plugin-sonarjs'
import unicorn from 'eslint-plugin-unicorn'
import tseslint from 'typescript-eslint'

import { sonarRules } from '../../eslint-sonar.mjs'
import { typeAwareRules } from '../eslint-type-aware.mjs'

const sonarPlugins = { sonarjs, unicorn, promise, import: importPlugin, '@typescript-eslint': tseslint.plugin }
// Rules existing code still breaks, see sonarRules in ../../eslint-sonar.mjs
const sonarWarnOnly = [
  '@typescript-eslint/no-empty-function',
  'max-params',
  'sonarjs/no-alphabetical-sort',
  'sonarjs/no-nested-template-literals',
  'sonarjs/redundant-type-aliases',
  'sonarjs/super-linear-regex',
  'unicorn/no-array-callback-reference',
]

export default tseslint.config(
  {
    ignores: ['eslint.config.mjs', 'dist/**', 'coverage/**', 'src/app/scenarios/assets/control-page.style.ts'],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      sourceType: 'module',
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { sonarjs, unicorn, promise, import: importPlugin },
    settings: {
      'import/resolver': { typescript: { project: `${import.meta.dirname}/tsconfig.json` } },
    },
  },
  // SonarCloud scans src but not the specs, see .sonarcloud.properties
  {
    files: ['src/**/*.ts', 'scripts/**/*.ts'],
    ignores: ['**/*.spec.ts'],
    rules: sonarRules({ language: 'ts', plugins: sonarPlugins, typed: true, warnOnly: sonarWarnOnly }),
  },
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      ...typeAwareRules,
      // Prettier's own line breaks trip it.
      'no-unexpected-multiline': 'off',
      // Vitest supplies these globals in every test module, so only lint catches one.
      'no-restricted-globals': [
        'error',
        ...['__dirname', '__filename', 'require', 'module', 'exports'].map((name) => ({
          name,
          message: 'The fake is ES modules: use import, import.meta.dirname or import.meta.filename.',
        })),
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
    },
  },
  // Controller -> Service -> Repository/Store: controllers reach state only through a service.
  {
    files: ['src/**/*.controller.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/*.repository', '**/*.repository.js', '**/common/store/**'],
              message: 'Controllers reach state through a service, not a repository or store.',
            },
          ],
        },
      ],
    },
  },
  // Native ESM exposes only the CommonJS exports cjs-module-lexer detects, so a runtime
  // `import * as X` / `export * as X` from a CommonJS package can break boot.
  {
    files: ['src/**/*.ts'],
    ignores: ['src/**/*.spec.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...[
          "ImportDeclaration[importKind!='type'][source.value=/^(?![./]|node:)/] > ImportNamespaceSpecifier",
          "ExportAllDeclaration[exportKind!='type'][exported!=null][source.value=/^(?![./]|node:)/]",
        ].map((selector) => ({
          selector,
          message:
            'Namespace imports from packages break under native ESM when the package is CommonJS; use a default or named import.',
        })),
      ],
    },
  },
  // An unbound or wildcard-bound app can be answered by another process on macOS.
  {
    files: ['test/**/*.ts', 'src/**/*.spec.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...[
          "CallExpression[callee.property.name='init'][arguments.length=0]",
          "CallExpression[callee.property.name='listen'][arguments.length<2]",
        ].map((selector) => ({
          selector,
          message:
            "Listen on loopback before supertest sends a request: createTestApp() from test/support/app.ts in e2e specs, app.listen(0, '127.0.0.1') in unit specs.",
        })),
      ],
    },
  }
)
