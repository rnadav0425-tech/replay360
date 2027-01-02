#!/usr/bin/env node
/**
 * Builds and publishes ONLY the sanitized Vite production dist/ bundle
 * to the orphan `gh-pages` branch for temporary HTTPS phone preview testing.
 *
 * Security / hygiene guarantees:
 * - Never merges into `main` or changes repository visibility.
 * - Never publishes repo root, src/, tests/, docs/, fixtures, or unapproved media.
 * - Explicitly sets VITE_BASE_PATH=/replay360/ and disables VITE_ENABLE_MARK_SERVE.
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const BASE_PATH = process.env.VITE_BASE_PATH || '/replay360/';

function run(cmd, cwd = REPO_ROOT, extraEnv = {}) {
  return execSync(cmd, {
    cwd,
    env: { ...process.env, ...extraEnv },
    stdio: 'inherit',
  });
}

function capture(cmd, cwd = REPO_ROOT) {
  return execSync(cmd, { cwd, encoding: 'utf8' }).trim();
}

function walkFiles(dir, prefix = '') {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, rel));
    } else {
      results.push(rel);
    }
  }
  return results;
}

const sourceCommit = capture('git rev-parse --short HEAD');
const sourceBranch = capture('git rev-parse --abbrev-ref HEAD');
const originUrl = capture('git remote get-url origin');

console.log(`[deploy-preview] Building sanitized production bundle for ${sourceBranch}@${sourceCommit} (base=${BASE_PATH})...`);
run('npm run build', REPO_ROOT, {
  VITE_BASE_PATH: BASE_PATH,
  VITE_ENABLE_MARK_SERVE: 'false',
});

// Strict dist/ hygiene audit before publishing
const distFiles = walkFiles(DIST_DIR);
const forbidden = distFiles.filter((f) => {
  const lower = f.toLowerCase();
  return (
    lower.endsWith('.mp4') ||
    lower.endsWith('.mov') ||
    lower.endsWith('.webm') ||
    lower.includes('zarina') ||
    lower.includes('sample-serve') ||
    lower.includes('fixture') ||
    lower.startsWith('tests/') ||
    lower.startsWith('src/') ||
    lower.startsWith('docs/')
  );
});

if (forbidden.length > 0) {
  throw new Error(`[deploy-preview] Refusing to publish forbidden files in dist/: ${forbidden.join(', ')}`);
}

const requiredFiles = [
  'index.html',
  'favicon.svg',
  'models/pose_landmarker_full.task',
];
for (const req of requiredFiles) {
  if (!distFiles.includes(req)) {
    throw new Error(`[deploy-preview] Missing required production asset in dist/: ${req}`);
  }
}

const indexHtml = fs.readFileSync(path.join(DIST_DIR, 'index.html'), 'utf8');
if (!indexHtml.includes(BASE_PATH)) {
  throw new Error(`[deploy-preview] Built index.html does not reference base path "${BASE_PATH}".`);
}

const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay360-gh-pages-'));
try {
  const remoteHeads = capture(`git ls-remote --heads "${originUrl}" gh-pages`);
  const hasRemoteGhPages = remoteHeads.length > 0;
  let previousDeployCommit = null;

  if (hasRemoteGhPages) {
    run(
      `git clone --branch gh-pages --single-branch --depth 1 "${originUrl}" "${stageDir}"`,
      REPO_ROOT,
    );
    previousDeployCommit = capture('git rev-parse --short HEAD', stageDir);
    // Clear previous tracked files while preserving .git history for instant rollback
    for (const entry of fs.readdirSync(stageDir)) {
      if (entry === '.git') continue;
      fs.rmSync(path.join(stageDir, entry), { recursive: true, force: true });
    }
  } else {
    run('git init -b gh-pages', stageDir);
    run(`git remote add origin "${originUrl}"`, stageDir);
  }

  fs.cpSync(DIST_DIR, stageDir, { recursive: true });
  fs.writeFileSync(path.join(stageDir, '.nojekyll'), '');

  run('git config user.name "Replay 360 Preview Builder"', stageDir);
  run('git config user.email "noreply@replay360.local"', stageDir);
  run('git add -A', stageDir);

  const pendingChanges = capture('git status --porcelain', stageDir);
  if (!pendingChanges) {
    console.log(
      `[deploy-preview] No asset changes compared to current gh-pages@${previousDeployCommit ?? 'none'}. Skipping empty commit.`,
    );
  } else {
    const rollbackNote = previousDeployCommit
      ? ` (parent gh-pages@${previousDeployCommit} preserved for rollback)`
      : '';
    run(
      `git commit -m "Deploy sanitized preview from ${sourceBranch}@${sourceCommit}${rollbackNote}"`,
      stageDir,
    );
    // Non-force push preserves prior gh-pages deployments for safe rollback
    run('git push origin gh-pages:gh-pages', stageDir);
    const deployedCommit = capture('git rev-parse --short HEAD', stageDir);
    console.log(
      `[deploy-preview] Published ${distFiles.length} sanitized files from ${sourceBranch}@${sourceCommit} to origin/gh-pages@${deployedCommit}${rollbackNote}.`,
    );
  }
} finally {
  fs.rmSync(stageDir, { recursive: true, force: true });
}
