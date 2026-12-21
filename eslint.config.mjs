import { includeIgnoreFile } from '@eslint/compat'
import pluginJs from '@eslint/js'
import importPlugin from 'eslint-plugin-import'
import promise from 'eslint-plugin-promise'
import sonarjs from 'eslint-plugin-sonarjs'
import unicorn from 'eslint-plugin-unicorn'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import { sonarRules } from './eslint-sonar.mjs'

// The repo's own scripts and configs. app, packages and e2e have their own configs.
const sonarPlugins = { sonarjs, unicorn, promise, import: importPlugin, '@typescript-eslint': tseslint.plugin }
// Rules existing code still breaks, see sonarRules in eslint-sonar.mjs
const sonarWarnOnly = [
  'sonarjs/cognitive-complexity',
  'sonarjs/no-nested-template-literals',
  'sonarjs/no-os-command-from-path',
  'unicorn/no-anonymous-default-export',
  'unicorn/no-array-callback-reference',
  'unicorn/prefer-native-coercion-functions',
  'unicorn/prefer-node-protocol',
  'unicorn/prefer-set-has',
  'unicorn/prefer-string-raw',
  'unicorn/prefer-string-replace-all',
]
// Files .sonarcloud.properties keeps out of analysis
const sonarExclusions = ['**/*.test.{ts,tsx}']

export default [
  includeIgnoreFile(`${import.meta.dirname}/.gitignore`),
  {
    ignores: ['app/', 'packages/', 'e2e/', '.yarn/'],
  },
  pluginJs.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    plugins: { sonarjs, unicorn, promise, import: importPlugin },
    settings: {
      'import/resolver': { typescript: { project: `${import.meta.dirname}/scripts/bcsc-test/tsconfig.json` } },
    },
  },
  {
    files: ['**/*.js'],
    languageOptions: { sourceType: 'commonjs' },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    rules: { '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }] },
  },
  // SonarCloud's rules, so they show in the editor and in `yarn lint` before a PR gets them as Sonar comments
  {
    files: ['**/*.ts'],
    ignores: sonarExclusions,
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: sonarRules({ language: 'ts', plugins: sonarPlugins, typed: true, warnOnly: sonarWarnOnly }),
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    rules: sonarRules({ language: 'js', plugins: sonarPlugins, typed: false, warnOnly: sonarWarnOnly }),
  },
]
