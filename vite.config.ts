import { execSync } from 'node:child_process';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

function safeGit(cmd: string, fallback: string): string {
  try {
    return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || fallback;
  } catch {
    return fallback;
  }
}

const buildCommit = safeGit('git rev-parse --short HEAD', 'local');
const buildBranch = safeGit('git rev-parse --abbrev-ref HEAD', 'unknown');
const buildTime = new Date().toISOString();

const basePath = process.env.VITE_BASE_PATH || '/';

export default defineConfig({
  base: basePath,
  plugins: [react()],
  define: {
    __REPLAY360_BUILD_COMMIT__: JSON.stringify(buildCommit),
    __REPLAY360_BUILD_BRANCH__: JSON.stringify(buildBranch),
    __REPLAY360_BUILD_TIME__: JSON.stringify(buildTime),
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
  },
});
