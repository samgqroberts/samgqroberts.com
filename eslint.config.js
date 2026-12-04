import js from '@eslint/js';
import eslintPluginAstro from 'eslint-plugin-astro';
import eslintPluginPrettier from 'eslint-plugin-prettier/recommended';
import simpleImportSort from 'eslint-plugin-simple-import-sort';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default [
  { ignores: ['dist/', '.astro/', 'node_modules/', 'public/supervirus/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...eslintPluginAstro.configs.recommended,
  ...eslintPluginAstro.configs['jsx-a11y-recommended'],
  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.node }
    },
    plugins: { 'simple-import-sort': simpleImportSort },
    rules: {
      '@typescript-eslint/explicit-function-return-type': 'off',
      'simple-import-sort/imports': 'error'
    }
  },
  // Make sure this is always the last element in the array.
  eslintPluginPrettier,
  // The prettier config above would re-enable prettier on the virtual files
  // eslint-plugin-astro extracts from <script> blocks, which prettier can't
  // parse on their own. prettier-plugin-astro already formats them in place.
  {
    files: ['**/*.astro/*.js', '**/*.astro/*.ts'],
    rules: { 'prettier/prettier': 'off' }
  }
];
