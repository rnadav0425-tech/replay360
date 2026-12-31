import { describe, expect, it } from 'vitest';
import {
  MAX_VIDEO_FILE_BYTES,
  validateVideoFileBasic,
  VideoValidationError,
} from '../src/video/videoLoader';

describe('Video file validation', () => {
  it('rejects unsupported non-video file types clearly', () => {
    expect(() =>
      validateVideoFileBasic({
        name: 'notes.txt',
        type: 'text/plain',
        size: 1024,
      }),
    ).toThrow(VideoValidationError);

    try {
      validateVideoFileBasic({
        name: 'photo.jpg',
        type: 'image/jpeg',
        size: 4096,
      });
    } catch (err) {
      expect(err).toBeInstanceOf(VideoValidationError);
      expect((err as VideoValidationError).code).toBe('unsupported_format');
    }
  });

  it('rejects empty 0-byte files', () => {
    try {
      validateVideoFileBasic({
        name: 'empty.mp4',
        type: 'video/mp4',
        size: 0,
      });
      expect.unreachable();
    } catch (err) {
      expect((err as VideoValidationError).code).toBe('empty_file');
    }
  });

  it('rejects files larger than the 500 MB browser memory guard', () => {
    try {
      validateVideoFileBasic({
        name: 'huge.mov',
        type: 'video/quicktime',
        size: MAX_VIDEO_FILE_BYTES + 1,
      });
      expect.unreachable();
    } catch (err) {
      expect((err as VideoValidationError).code).toBe('file_too_large');
    }
  });

  it('accepts valid MP4 and MOV files including mobile files with empty MIME type', () => {
    expect(() =>
      validateVideoFileBasic({
        name: 'serve.mp4',
        type: 'video/mp4',
        size: 5_000_000,
      }),
    ).not.toThrow();

    expect(() =>
      validateVideoFileBasic({
        name: 'IMG_1024.MOV',
        type: '',
        size: 12_000_000,
      }),
    ).not.toThrow();
  });
});
