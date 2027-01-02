import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const publicWasmDir = path.join(rootDir, 'public', 'wasm');
const publicModelsDir = path.join(rootDir, 'public', 'models');
const nodeWasmDir = path.join(rootDir, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');

// Pinned MediaPipe Pose Landmarker Full (Float16, version 1) + verified SHA-256 checksum
const MODEL_FILENAME = 'pose_landmarker_full.task';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';
const EXPECTED_MODEL_SHA256 =
  '4eaa5eb7a98365221087693fcc286334cf0858e2eb6e15b506aa4a7ecdcec4ad';

const REQUIRED_WASM_FILES = [
  'vision_wasm_internal.js',
  'vision_wasm_internal.wasm',
  'vision_wasm_module_internal.js',
  'vision_wasm_module_internal.wasm',
];

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function syncWasm() {
  ensureDir(publicWasmDir);
  for (const filename of REQUIRED_WASM_FILES) {
    const src = path.join(nodeWasmDir, filename);
    const dest = path.join(publicWasmDir, filename);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing MediaPipe WASM source file: ${src}`);
    }
    if (!fs.existsSync(dest) || fs.statSync(src).size !== fs.statSync(dest).size) {
      fs.copyFileSync(src, dest);
      console.log(`[sync-assets] Copied ${filename}`);
    }
  }
}

function downloadFile(url, destPath) {
  return new Promise((resolve, reject) => {
    const tempPath = `${destPath}.tmp`;
    const file = fs.createWriteStream(tempPath);

    https
      .get(url, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          file.close();
          fs.rmSync(tempPath, { force: true });
          downloadFile(res.headers.location, destPath).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) {
          file.close();
          fs.rmSync(tempPath, { force: true });
          reject(new Error(`Failed to download ${url}: HTTP ${res.statusCode}`));
          return;
        }
        res.pipe(file);
        file.on('finish', () => {
          file.close(() => {
            fs.renameSync(tempPath, destPath);
            resolve();
          });
        });
      })
      .on('error', (err) => {
        file.close();
        fs.rmSync(tempPath, { force: true });
        reject(err);
      });
  });
}

async function syncModel() {
  ensureDir(publicModelsDir);
  const modelPath = path.join(publicModelsDir, MODEL_FILENAME);

  if (fs.existsSync(modelPath)) {
    const existingHash = sha256File(modelPath);
    if (existingHash === EXPECTED_MODEL_SHA256) {
      console.log(`[sync-assets] ${MODEL_FILENAME} verified (sha256:${existingHash.slice(0, 12)}...).`);
      return;
    }
    console.warn(
      `[sync-assets] Existing ${MODEL_FILENAME} checksum mismatch (${existingHash}); re-downloading pinned model...`,
    );
    fs.rmSync(modelPath, { force: true });
  }

  console.log(`[sync-assets] Downloading pinned ${MODEL_FILENAME} (v1, float16)...`);
  await downloadFile(MODEL_URL, modelPath);

  const actualHash = sha256File(modelPath);
  if (actualHash !== EXPECTED_MODEL_SHA256) {
    fs.rmSync(modelPath, { force: true });
    throw new Error(
      `SHA-256 checksum verification failed for ${MODEL_FILENAME}! Expected ${EXPECTED_MODEL_SHA256}, got ${actualHash}.`,
    );
  }
  console.log(`[sync-assets] Downloaded and verified ${MODEL_FILENAME} (sha256:${actualHash.slice(0, 12)}...).`);
}

async function main() {
  syncWasm();
  await syncModel();
}

main().catch((err) => {
  console.error('[sync-assets] Error:', err.message);
  process.exit(1);
});
