import js from '@eslint/js';
import ts from 'typescript-eslint';

export default ts.config(
  { ignores: ['**/dist/**', '.pnpm-store/**', 'playwright-report/**', 'test-results/**'] },
  { files: ['**/*.ts', '**/*.tsx'], extends: [js.configs.recommended, ...ts.configs.recommended] },
);
