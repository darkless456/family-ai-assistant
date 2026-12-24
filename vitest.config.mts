import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

const fromRoot = (path: string): string =>
  fileURLToPath(new URL(path, import.meta.url));

// Pure-logic tests only (no React Native runtime): colocated *.test.ts files.
export default defineConfig({
  resolve: {
    alias: {
      '@family-ai/plugin-sdk': fromRoot('./packages/plugin-sdk/src/index.ts'),
      '@family-ai/design-tokens': fromRoot('./packages/design-tokens/src/index.ts'),
      '@family-ai/shared-ui': fromRoot('./packages/shared-ui/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    include: [
      'apps/mobile/src/**/*.test.ts',
      'packages/*/src/**/*.test.ts',
      'plugins/*/src/**/*.test.ts',
    ],
    exclude: ['**/node_modules/**', '**/dist/**'],
  },
});
