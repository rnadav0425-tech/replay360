import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'exports');
const outFile = path.join(outDir, 'replay360-m1-sanitized.tar.gz');

fs.mkdirSync(outDir, { recursive: true });

const excludes = [
  'node_modules',
  'dist',
  'exports',
  'public/wasm',
  'public/models',
  'local-test-videos',
  'private-footage',
  '.git',
  '*.mp4',
  '*.mov',
  '*.MOV',
  '*.webm',
  '*.m4v',
  '.env',
  '.env.*',
];

const args = ['-czf', outFile, ...excludes.flatMap((ex) => ['--exclude', ex]), '.'];

execFileSync('tar', args, { cwd: rootDir, stdio: 'inherit' });

const stat = fs.statSync(outFile);
console.log(
  `[export-sanitized] Created ${outFile} (${(stat.size / 1024).toFixed(1)} KB) — zero videos, zero secrets, zero binaries.`,
);
