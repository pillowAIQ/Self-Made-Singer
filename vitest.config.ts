import { defineConfig } from 'vitest/config';

// Wave 0 vitest config. Pure-fn tests (rms, constraints) run in the default
// `node` environment. The worklet-offline test needs a real OfflineAudioContext,
// so it pins its own environment via a per-file `// @vitest-environment` comment
// if jsdom were the default — but here the default is node, which is what we want.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // AudioWorklet tests load a real .ts?url module — ensure Vite transforms it.
    pool: 'forks',
  },
});
