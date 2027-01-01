import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { PoseLandmark } from '../types/analysis';

export const POSE_MODEL_NAME = 'MediaPipe Pose Landmarker (Full, Float16)';
/** Pinned SHA-256 matching scripts/sync-assets.mjs — auto-invalidates pre-analyzed demo if model changes. */
export const POSE_MODEL_SHA256 =
  '4eaa5eb7a98365221087693fcc286334cf0858e2eb6e15b506aa4a7ecdcec4ad';
export function resolvePublicAssetPath(
  relativePath: string,
  baseUrl: string = import.meta.env.BASE_URL ?? '/',
): string {
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const normalizedRel = relativePath.replace(/^\/+/, '');
  return `${normalizedBase}${normalizedRel}`;
}

export const DEFAULT_WASM_BASE_PATH = resolvePublicAssetPath('wasm');
export const DEFAULT_MODEL_ASSET_PATH = resolvePublicAssetPath('models/pose_landmarker_full.task');

export class PoseModelLoadError extends Error {
  readonly causeDetail?: string;

  constructor(message: string, causeDetail?: string) {
    super(message);
    this.name = 'PoseModelLoadError';
    this.causeDetail = causeDetail;
  }
}

export interface PoseEngineConfig {
  wasmBasePath?: string;
  modelAssetPath?: string;
  /** Optional explicit failure simulation for QA verification (never used silently) */
  simulateLoadFailure?: boolean;
  /** Forces tearing down any pooled instance and creating a brand-new tracker */
  forceFreshInstance?: boolean;
}

export interface PoseEngineInstance {
  readonly delegateUsed: 'GPU' | 'CPU';
  readonly modelName: string;
  detectFrame: (canvas: HTMLCanvasElement, timestampMs: number) => PoseLandmark[];
  close: () => void;
}

export function isModelErrorSimulationRequested(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('simulateModelError') === '1';
  } catch {
    return false;
  }
}

const modelBytesCache = new Map<string, Uint8Array>();
const filesetCache = new Map<
  string,
  Promise<Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>>
>();

interface PooledLandmarker {
  key: string;
  landmarker: PoseLandmarker;
  delegateUsed: 'GPU' | 'CPU';
  lastMonotonicMs: number;
}

let pooledInstance: PooledLandmarker | null = null;

function disposePooledInstance(): void {
  if (!pooledInstance) return;
  try {
    pooledInstance.landmarker.close();
  } catch {
    // Ignore close errors
  }
  pooledInstance = null;
}

/**
 * Detects whether WebGL2 is backed by a real hardware GPU rather than a CPU software
 * rasterizer (e.g., SwiftShader or llvmpipe). Running MediaPipe's GPU delegate on a
 * software WebGL renderer is slower and can destabilize browser video decoders.
 */
function hasHardwareWebGL2(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return false;
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || '')
      : String(gl.getParameter(gl.RENDERER) || '');
    const lower = renderer.toLowerCase();
    const isSoftware =
      lower.includes('swiftshader') ||
      lower.includes('llvmpipe') ||
      lower.includes('software') ||
      lower.includes('basic render') ||
      lower.includes('mesa offscreen');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return !isSoftware;
  } catch {
    return false;
  }
}

/**
 * Loads the self-hosted MediaPipe Pose Landmarker WASM runtime and `.task` model.
 * Reuses the initialized WASM instance cleanly across analyses in the same session
 * (avoiding redundant `/wasm` and `/models` re-fetches), while advancing a monotonic
 * video-clock offset between distinct clips so MediaPipe's temporal tracker stays clean.
 * Never fabricates pose landmarks if initialization fails.
 */
export async function createPoseEngine(
  config: PoseEngineConfig = {},
): Promise<PoseEngineInstance> {
  const wasmBasePath = config.wasmBasePath ?? DEFAULT_WASM_BASE_PATH;
  const modelAssetPath = config.modelAssetPath ?? DEFAULT_MODEL_ASSET_PATH;
  const simulateFailure = config.simulateLoadFailure ?? isModelErrorSimulationRequested();
  const poolKey = `${wasmBasePath}::${modelAssetPath}`;

  if (simulateFailure) {
    throw new PoseModelLoadError(
      'Pose detection model failed to load (simulated failure mode active). No fallback or synthetic analysis will be generated.',
      'Simulated via simulateLoadFailure / ?simulateModelError=1',
    );
  }

  if (config.forceFreshInstance) {
    disposePooledInstance();
  }

  if (pooledInstance && pooledInstance.key === poolKey) {
    // Jump monotonic clock forward by 10 seconds between runs so MediaPipe treats the new
    // clip independently without needing to reload WASM scripts.
    pooledInstance.lastMonotonicMs += 10_000;
    const baseOffsetMs = pooledInstance.lastMonotonicMs;
    const pool = pooledInstance;

    return {
      delegateUsed: pool.delegateUsed,
      modelName: POSE_MODEL_NAME,
      detectFrame(canvas: HTMLCanvasElement, timestampMs: number): PoseLandmark[] {
        const candidateMs = baseOffsetMs + Math.max(0, Math.round(timestampMs));
        const safeMs = Math.max(pool.lastMonotonicMs + 1, candidateMs);
        pool.lastMonotonicMs = safeMs;

        const result = pool.landmarker.detectForVideo(canvas, safeMs);
        const firstPose = result.landmarks?.[0];
        if (!firstPose || firstPose.length === 0) {
          return [];
        }
        return firstPose.map((lm) => ({
          x: lm.x,
          y: lm.y,
          z: lm.z,
          visibility: typeof lm.visibility === 'number' ? lm.visibility : 1,
        }));
      },
      close() {
        // Keep pooled instance warm for instant subsequent analyses in this browser tab
      },
    };
  }

  // Fetch local model asset once via standard GET (and cache in memory across runs)
  let modelBytes = modelBytesCache.get(modelAssetPath);
  if (!modelBytes) {
    try {
      const response = await fetch(modelAssetPath, { method: 'GET' });
      if (!response.ok) {
        throw new PoseModelLoadError(
          `Local pose model file could not be loaded (HTTP ${response.status} at ${modelAssetPath}). Run "npm run setup:assets" or verify deployment assets.`,
          `HTTP ${response.status}`,
        );
      }
      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      const buffer = await response.arrayBuffer();
      if (contentType.includes('text/html') || buffer.byteLength < 100_000) {
        throw new PoseModelLoadError(
          `Invalid pose model payload returned from ${modelAssetPath} (${buffer.byteLength} bytes). Ensure "npm run setup:assets" has populated public/models/.`,
          `content-type=${contentType}, bytes=${buffer.byteLength}`,
        );
      }
      modelBytes = new Uint8Array(buffer);
      modelBytesCache.set(modelAssetPath, modelBytes);
    } catch (err) {
      if (err instanceof PoseModelLoadError) throw err;
      throw new PoseModelLoadError(
        'Unable to reach the local pose model file. Check your connection to the app host or verify local model assets.',
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  let visionFileset;
  try {
    let filesetPromise = filesetCache.get(wasmBasePath);
    if (!filesetPromise) {
      filesetPromise = FilesetResolver.forVisionTasks(wasmBasePath);
      filesetCache.set(wasmBasePath, filesetPromise);
    }
    visionFileset = await filesetPromise;
  } catch (err) {
    filesetCache.delete(wasmBasePath);
    throw new PoseModelLoadError(
      'Failed to initialize the WebAssembly vision runtime in this browser. Ensure WebAssembly is enabled and retry.',
      err instanceof Error ? err.message : String(err),
    );
  }

  const createWithDelegate = async (delegate: 'GPU' | 'CPU'): Promise<PoseLandmarker> => {
    return PoseLandmarker.createFromOptions(visionFileset, {
      baseOptions: {
        // Slice buffer because MediaPipe may transfer/consume the underlying ArrayBuffer on init
        modelAssetBuffer: modelBytes.slice(),
        delegate,
      },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: 0.45,
      minPosePresenceConfidence: 0.45,
      minTrackingConfidence: 0.45,
      outputSegmentationMasks: false,
    });
  };

  let landmarker: PoseLandmarker;
  let delegateUsed: 'GPU' | 'CPU' = 'CPU';

  if (hasHardwareWebGL2()) {
    try {
      landmarker = await createWithDelegate('GPU');
      delegateUsed = 'GPU';
    } catch (gpuError) {
      try {
        landmarker = await createWithDelegate('CPU');
        delegateUsed = 'CPU';
      } catch (cpuError) {
        const detail = `GPU: ${gpuError instanceof Error ? gpuError.message : String(gpuError)} | CPU: ${cpuError instanceof Error ? cpuError.message : String(cpuError)}`;
        throw new PoseModelLoadError(
          'The pose estimation model could not be initialized on either GPU or CPU in this browser. Analysis cannot run without a working pose model.',
          detail,
        );
      }
    }
  } else {
    try {
      landmarker = await createWithDelegate('CPU');
      delegateUsed = 'CPU';
    } catch (cpuError) {
      throw new PoseModelLoadError(
        'The pose estimation model could not be initialized on CPU WASM in this browser. Analysis cannot run without a working pose model.',
        cpuError instanceof Error ? cpuError.message : String(cpuError),
      );
    }
  }

  disposePooledInstance();
  pooledInstance = {
    key: poolKey,
    landmarker,
    delegateUsed,
    lastMonotonicMs: 0,
  };
  const pool = pooledInstance;

  return {
    delegateUsed,
    modelName: POSE_MODEL_NAME,
    detectFrame(canvas: HTMLCanvasElement, timestampMs: number): PoseLandmark[] {
      const candidateMs = Math.max(0, Math.round(timestampMs));
      const safeMs = Math.max(pool.lastMonotonicMs + 1, candidateMs);
      pool.lastMonotonicMs = safeMs;

      const result = pool.landmarker.detectForVideo(canvas, safeMs);
      const firstPose = result.landmarks?.[0];
      if (!firstPose || firstPose.length === 0) {
        return [];
      }
      return firstPose.map((lm) => ({
        x: lm.x,
        y: lm.y,
        z: lm.z,
        visibility: typeof lm.visibility === 'number' ? lm.visibility : 1,
      }));
    },
    close() {
      // Keep pooled instance warm across clips in this tab (disposed on forceFreshInstance)
    },
  };
}
