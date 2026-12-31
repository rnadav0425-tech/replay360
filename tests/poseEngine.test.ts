import { describe, expect, it, vi } from 'vitest';
import { createPoseEngine, PoseModelLoadError } from '../src/pose/poseEngine';

describe('Pose engine failure handling', () => {
  it('throws PoseModelLoadError when failure simulation is enabled and never returns fake data', async () => {
    await expect(createPoseEngine({ simulateLoadFailure: true })).rejects.toThrow(
      PoseModelLoadError,
    );
  });

  it('throws PoseModelLoadError when the local model asset returns HTTP 404', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 404 }));

    try {
      await expect(
        createPoseEngine({ modelAssetPath: '/models/missing.task' }),
      ).rejects.toThrow(PoseModelLoadError);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
