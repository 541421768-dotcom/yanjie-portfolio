import js from '@eslint/js';
import parser from '@typescript-eslint/parser';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';

export default defineConfig([
  globalIgnores(['.netlify/**', 'public/admin-auth.js', 'examples/**']),
  {
    files: ['**/*.{js,mjs,ts,mts,tsx}'],
    extends: [js.configs.recommended],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ['**/*.{ts,mts,tsx}'],
    languageOptions: { parser },
    rules: { 'no-undef': 'off', 'no-unused-vars': 'off' },
  },
]);
