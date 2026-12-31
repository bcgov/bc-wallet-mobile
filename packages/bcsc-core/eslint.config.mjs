import { fixupConfigRules } from '@eslint/compat';
import { FlatCompat } from '@eslint/eslintrc';
import js from '@eslint/js';
import prettier from 'eslint-plugin-prettier/recommended';
import promise from 'eslint-plugin-promise';
import sonarjs from 'eslint-plugin-sonarjs';
import tsdoc from 'eslint-plugin-tsdoc';
import unicorn from 'eslint-plugin-unicorn';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tseslint from 'typescript-eslint';
import { reactNativeUnsafe, sonarRules } from '../../eslint-sonar.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);
const compat = new FlatCompat({
  baseDirectory: __dirname,
  // @react-native's plugins are its own dependencies, so they're found from there, not from wherever yarn hoists them
  resolvePluginsRelativeTo: path.dirname(require.resolve('@react-native/eslint-config/package.json')),
  recommendedConfig: js.configs.recommended,
  allConfig: js.configs.all,
});

// @react-native registers @typescript-eslint for TypeScript files, so it is passed here only to look up rules
const sonarPlugins = { sonarjs, unicorn, promise };
// Rules existing code still breaks, see sonarRules in ../../eslint-sonar.mjs
const sonarWarnOnly = ['@typescript-eslint/require-await'];
// Files .sonarcloud.properties keeps out of analysis
const sonarExclusions = ['**/__tests__/**', '**/__mocks__/**', '**/*.test.{ts,tsx}'];

export default [
  {
    ignores: ['node_modules/', 'lib/', 'android/', 'ios/'],
  },
  ...fixupConfigRules(compat.extends('@react-native')),
  prettier,
  { files: ['**/*.mjs'], languageOptions: { ecmaVersion: 'latest', sourceType: 'module' } },
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { tsdoc },
    rules: { 'tsdoc/syntax': 'error' },
  },
  {
    rules: {
      'react/react-in-jsx-scope': 'off',
      'prettier/prettier': [
        'error',
        {
          printWidth: 120,
          quoteProps: 'consistent',
          singleQuote: true,
          tabWidth: 2,
          trailingComma: 'es5',
          useTabs: false,
        },
      ],
    },
  },
  // SonarCloud's rules, so they show in the editor and in `yarn lint` before a PR gets them as Sonar comments
  {
    files: ['**/*.{ts,tsx}'],
    ignores: sonarExclusions,
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: __dirname,
      },
    },
    plugins: sonarPlugins,
    rules: sonarRules({
      language: 'ts',
      plugins: { ...sonarPlugins, '@typescript-eslint': tseslint.plugin },
      typed: true,
      warnOnly: sonarWarnOnly,
      off: reactNativeUnsafe,
    }),
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    ignores: sonarExclusions,
    plugins: sonarPlugins,
    rules: sonarRules({ language: 'js', plugins: sonarPlugins, typed: false, warnOnly: sonarWarnOnly }),
  },
];
