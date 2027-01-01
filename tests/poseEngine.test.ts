import { describe, expect, it, vi } from 'vitest';
import {
  createPoseEngine,
  PoseModelLoadError,
  resolvePublicAssetPath,
} from '../src/pose/poseEngine';

describe('Pose engine failure handling & subdirectory asset resolution', () => {
  it('resolves model and WASM asset paths cleanly under root and repository subdirectory base paths', () => {
    expect(resolvePublicAssetPath('models/pose_landmarker_full.task', '/')).toBe(
      '/models/pose_landmarker_full.task',
    );
    expect(resolvePublicAssetPath('models/pose_landmarker_full.task', '/replay360/')).toBe(
      '/replay360/models/pose_landmarker_full.task',
    );
    expect(resolvePublicAssetPath('/wasm', '/replay360')).toBe('/replay360/wasm');
  });

  it('throws PoseModelLoadError when failure simulation is enabled and never returns fake data', async () => {
    await expect(createPoseEngine({ simulateLoadFailure: true })).rejects.toThrow(
      PoseModelLoadError,
    );
  });

  it('throws PoseModelLoadError when the local model asset returns HTTP 404 or an HTML fallback page', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(
        new Response('<!doctype html><html><body>Not found</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
      );

    try {
      await expect(
        createPoseEngine({ modelAssetPath: '/replay360/models/missing.task' }),
      ).rejects.toThrow(PoseModelLoadError);
      await expect(
        createPoseEngine({ modelAssetPath: '/replay360/models/html-fallback.task' }),
      ).rejects.toThrow(PoseModelLoadError);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
