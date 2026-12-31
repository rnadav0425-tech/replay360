import type { VideoMetadata } from '../types/analysis';
import { releaseVideoObjectUrl } from '../privacy/privacyGuard';

export const SUPPORTED_EXTENSIONS = ['.mp4', '.mov', '.webm', '.m4v', '.ogg'] as const;
export const MAX_VIDEO_FILE_BYTES = 500 * 1024 * 1024; // 500 MB guard for browser memory

export class VideoValidationError extends Error {
  readonly code:
    | 'unsupported_format'
    | 'file_too_large'
    | 'empty_file'
    | 'decode_failed'
    | 'invalid_duration';

  constructor(
    code: VideoValidationError['code'],
    message: string,
  ) {
    super(message);
    this.name = 'VideoValidationError';
    this.code = code;
  }
}

export function isSupportedVideoFile(file: Pick<File, 'name' | 'type'>): boolean {
  const lowerName = file.name.toLowerCase();
  const hasSupportedExt = SUPPORTED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const mime = (file.type || '').toLowerCase();

  if (mime.startsWith('video/')) {
    return true;
  }
  // Some mobile browsers leave MIME empty for .mov / .mp4 files
  if (!mime && hasSupportedExt) {
    return true;
  }
  return false;
}

export function validateVideoFileBasic(file: Pick<File, 'name' | 'type' | 'size'>): void {
  if (file.size <= 0) {
    throw new VideoValidationError(
      'empty_file',
      'The selected file is empty (0 bytes). Please choose a valid video recording.',
    );
  }
  if (file.size > MAX_VIDEO_FILE_BYTES) {
    throw new VideoValidationError(
      'file_too_large',
      `This video is ${(file.size / (1024 * 1024)).toFixed(0)} MB, which exceeds the 500 MB local browser limit. Trim the clip to a single serve on your device first.`,
    );
  }
  if (!isSupportedVideoFile(file)) {
    throw new VideoValidationError(
      'unsupported_format',
      `Unsupported file format ("${file.name}"). Upload a browser-playable video such as MP4, MOV (H.264/HEVC where supported), or WebM.`,
    );
  }
}

/**
 * Loads a local File into a hidden HTMLVideoElement purely in browser memory to verify
 * decodability and extract genuine duration, pixel dimensions, and orientation.
 */
export async function loadLocalVideoMetadata(file: File): Promise<VideoMetadata> {
  validateVideoFileBasic(file);

  const objectUrl = URL.createObjectURL(file);

  try {
    const metadata = await new Promise<Omit<VideoMetadata, 'objectUrl'>>((resolve, reject) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;

      let settled = false;
      const timeoutId = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(
          new VideoValidationError(
            'decode_failed',
            'Timed out while reading video metadata. The file may use an unsupported codec (such as certain HEVC profiles on desktop) or be corrupted.',
          ),
        );
      }, 10_000);

      const cleanup = () => {
        window.clearTimeout(timeoutId);
        video.onloadedmetadata = null;
        video.onerror = null;
        video.removeAttribute('src');
        video.load();
      };

      video.onloadedmetadata = () => {
        if (settled) return;
        settled = true;
        const durationSec = video.duration;
        const width = video.videoWidth;
        const height = video.videoHeight;
        cleanup();

        if (!Number.isFinite(durationSec) || durationSec <= 0.15) {
          reject(
            new VideoValidationError(
              'invalid_duration',
              'Could not determine a valid video duration. Ensure the clip is at least 0.2 seconds long and properly finalized.',
            ),
          );
          return;
        }
        if (width <= 0 || height <= 0) {
          reject(
            new VideoValidationError(
              'decode_failed',
              'This file contains no decodable video track. Your browser may not support its video codec—try converting to standard H.264 MP4.',
            ),
          );
          return;
        }

        const aspectRatio = width / height;
        const orientation: VideoMetadata['orientation'] =
          Math.abs(aspectRatio - 1) < 0.05
            ? 'square'
            : aspectRatio > 1
              ? 'landscape'
              : 'portrait';

        resolve({
          fileName: file.name,
          fileSizeBytes: file.size,
          mimeType: file.type || 'video/unknown',
          durationSec,
          width,
          height,
          aspectRatio,
          orientation,
        });
      };

      video.onerror = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(
          new VideoValidationError(
            'decode_failed',
            'Your browser could not decode this video file. It may be corrupted or encoded with an unsupported codec (try H.264 MP4 or compatible MOV).',
          ),
        );
      };

      video.src = objectUrl;
    });

    return {
      ...metadata,
      objectUrl,
    };
  } catch (err) {
    releaseVideoObjectUrl(objectUrl);
    throw err;
  }
}
