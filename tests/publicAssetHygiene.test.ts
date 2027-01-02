import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '..');

function walkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

describe('REGRESSION: old players completely removed from public experience and production assets', () => {
  it('removes all old sample videos and precomputed-demo cache from public/', () => {
    const publicDir = path.join(REPO_ROOT, 'public');
    const publicFiles = walkFiles(publicDir).map((f) => path.relative(REPO_ROOT, f));

    expect(fs.existsSync(path.join(publicDir, 'samples'))).toBe(false);
    expect(publicFiles.some((f) => /sample-serve-side-view/i.test(f))).toBe(false);
    expect(publicFiles.some((f) => /zarina|diyas/i.test(f))).toBe(false);
    expect(publicFiles.some((f) => /precomputed-demo\.json/i.test(f))).toBe(false);
  });

  it('contains zero hardcoded references to old players or stale credits anywhere in src/', () => {
    const srcFiles = walkFiles(path.join(REPO_ROOT, 'src')).filter((f) =>
      /\.(ts|tsx|css|html)$/.test(f),
    );
    const forbiddenPatterns = [
      /Zarina\s+Diyas/i,
      /\bDiyas\b/i,
      /Sample\s+player/i,
      /Wimbledon\s+2017/i,
      /Temp\s+ref/i,
      /Temporary\s+reference/i,
      /her\s+knee\s+bend/i,
      /Dardo\s+86/i,
      /John\s+Lees\s+Edmondson/i,
      /precomputed-demo\.json/i,
    ];

    const violations: string[] = [];
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      for (const pattern of forbiddenPatterns) {
        if (pattern.test(content)) {
          violations.push(`${path.relative(REPO_ROOT, file)} matched ${pattern}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('preserves attribution metadata for fixture clips kept exclusively inside tests/fixtures/', () => {
    const attrPath = path.join(REPO_ROOT, 'tests', 'fixtures', 'ATTRIBUTION.md');
    expect(fs.existsSync(attrPath)).toBe(true);
    const text = fs.readFileSync(attrPath, 'utf8');
    expect(text).toMatch(/CC BY-SA/i);
  });
});
