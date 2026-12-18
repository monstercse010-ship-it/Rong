import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@rong/shared': path.resolve(__dirname, 'shared/src/index.ts'),
    },
  },
  test: {
    setupFiles: ['client/tests/setup.ts'],
    include: [
      'shared/tests/**/*.test.ts',
      'server/tests/**/*.test.ts',
      'client/tests/**/*.test.ts',
      'client/tests/**/*.test.tsx',
    ],
  },
});
