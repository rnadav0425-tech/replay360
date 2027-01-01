import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'exports');
const outFile = path.join(outDir, 'replay360-source-bundle.tar.gz');

/**
 * Explicit allowlist of approved repository source, test, config, and documentation paths.
 * Never relies on an exclusion blacklist, preventing untracked personal videos, private notes,
 * or environment files from ever entering an exported archive.
 */
const APPROVED_PATHS = [
  '.gitignore',
  '.oxlintrc.json',
  'ANALYSIS.md',
  'CHANGELOG.md',
  'PROJECT_BRIEF.md',
  'README.md',
  'REVIEW.md',
  'index.html',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'tsconfig.app.json',
  'tsconfig.node.json',
  'vite.config.ts',
  'public/favicon.svg',
  'public/samples',
  'scripts/sync-assets.mjs',
  'scripts/export-sanitized-bundle.mjs',
  'src',
  'tests',
  'docs/screenshots',
];

const existingApproved = APPROVED_PATHS.filter((relPath) =>
  fs.existsSync(path.join(rootDir, relPath)),
);

fs.mkdirSync(outDir, { recursive: true });
execFileSync('tar', ['-czf', outFile, ...existingApproved], {
  cwd: rootDir,
  stdio: 'inherit',
});

const stat = fs.statSync(outFile);
console.log(
  `[export-allowlist] Created ${outFile} (${(stat.size / 1024).toFixed(1)} KB) from ${existingApproved.length} explicitly allowlisted paths.`,
);
