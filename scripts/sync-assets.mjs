import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const publicWasmDir = path.join(rootDir, 'public', 'wasm');
const publicModelsDir = path.join(rootDir, 'public', 'models');
const nodeWasmDir = path.join(rootDir, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');

const MODEL_FILENAME = 'pose_landmarker_full.task';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task';

const REQUIRED_WASM_FILES = [
  'vision_wasm_internal.js',
  'vision_wasm_internal.wasm',
  'vision_wasm_module_internal.js',
  'vision_wasm_module_internal.wasm',
];

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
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
  if (fs.existsSync(modelPath) && fs.statSync(modelPath).size > 1_000_000) {
    console.log(`[sync-assets] ${MODEL_FILENAME} already present.`);
    return;
  }
  console.log(`[sync-assets] Downloading ${MODEL_FILENAME} from official MediaPipe repository...`);
  await downloadFile(MODEL_URL, modelPath);
  console.log(`[sync-assets] Downloaded ${MODEL_FILENAME}.`);
}

async function main() {
  syncWasm();
  await syncModel();
}

main().catch((err) => {
  console.error('[sync-assets] Error:', err.message);
  process.exit(1);
});
