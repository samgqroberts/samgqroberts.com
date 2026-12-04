import { defineConfig } from 'vitest/config';

// Fast, always-on suite: colocated unit tests of pure transforms (src/**) and the
// parity-checker's own tests. Live-vs-dist parity and post-deploy checks are
// separate (checks/).
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'checks/**/*.test.mjs']
  }
});
