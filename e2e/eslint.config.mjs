import pluginJs from '@eslint/js'
import importPlugin from 'eslint-plugin-import'
import promise from 'eslint-plugin-promise'
import sonarjs from 'eslint-plugin-sonarjs'
import unicorn from 'eslint-plugin-unicorn'
import wdioPlugin from 'eslint-plugin-wdio'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import { sonarRules } from '../eslint-sonar.mjs'
import { typeAwareRules } from './eslint-type-aware.mjs'

const sonarPlugins = { sonarjs, unicorn, promise, import: importPlugin, '@typescript-eslint': tseslint.plugin }
// Rules existing code still breaks, see sonarRules in ../eslint-sonar.mjs
const sonarWarnOnly = [
  '@typescript-eslint/await-thenable',
  '@typescript-eslint/no-duplicate-enum-values',
  '@typescript-eslint/require-await',
  'sonarjs/cognitive-complexity',
  'sonarjs/concise-regex',
  'sonarjs/no-alphabetical-sort',
  'sonarjs/no-nested-template-literals',
  'sonarjs/prefer-regexp-exec',
  'unicorn/catch-error-name',
  'unicorn/no-array-callback-reference',
  'unicorn/prefer-array-find',
  'unicorn/prefer-at',
  'unicorn/prefer-native-coercion-functions',
  'unicorn/prefer-string-replace-all',
]

export default [
  {
    ignores: ['.yarn/', 'node_modules/', '.appium/', 'ias-fake/'],
  },
  pluginJs.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.node, ...wdioPlugin.configs['flat/recommended'].languageOptions.globals },
    },
    plugins: { wdio: wdioPlugin, sonarjs, unicorn, promise, import: importPlugin },
    settings: {
      'import/resolver': { typescript: { project: `${import.meta.dirname}/tsconfig.json` } },
    },
  },
  // SonarCloud's rules, so they show in the editor and in `yarn lint` before a PR gets them as Sonar comments
  {
    files: ['**/*.ts'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      ...sonarRules({ language: 'ts', plugins: sonarPlugins, typed: true, warnOnly: sonarWarnOnly }),
      ...typeAwareRules,
    },
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    rules: sonarRules({ language: 'js', plugins: sonarPlugins, typed: false, warnOnly: sonarWarnOnly }),
  },
]
