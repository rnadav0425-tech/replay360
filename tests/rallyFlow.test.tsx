import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { VideoMetadata } from '../src/types/analysis';
import App from '../src/App';

vi.mock('../src/video/videoLoader', async () => {
  const actual = await vi.importActual<typeof import('../src/video/videoLoader')>(
    '../src/video/videoLoader',
  );
  let seq = 0;
  return {
    ...actual,
    loadLocalVideoMetadata: vi.fn(async (file: File): Promise<VideoMetadata> => {
      seq += 1;
      return {
        fileName: file.name,
        fileSizeBytes: Math.max(1000, file.size),
        mimeType: file.type || 'video/mp4',
        durationSec: 25.0,
        width: 1280,
        height: 720,
        aspectRatio: 16 / 9,
        orientation: 'landscape',
        objectUrl: `blob:mock-rally-${seq}`,
        sourceFingerprint: `fp-${file.name}-${seq}`,
      };
    }),
  };
});

beforeAll(async () => {
  await import('../src/components/RallyReviewScreen');
});

describe('Rally Review & All Shots Library UI Workflow', () => {
  it('opens All shots library, routes other shots to Rally, marks 5+ shots out of order, edits/deletes, filters to Forehands, and clears marks when replacing video', async () => {
    render(<App />);

    // Open All shots panel from homepage selector
    fireEvent.click(document.getElementById('btn-open-all-shots')!);
    expect(document.getElementById('all-shots-homepage-panel')).toBeInTheDocument();
    expect(screen.getByText(/Serve and forehand have guided review/i)).toBeInTheDocument();

    // Expand Groundstrokes variations and select Backhand slice -> switches to Rally with label ready
    fireEvent.click(document.getElementById('btn-expand-group-groundstrokes')!);
    fireEvent.click(document.getElementById('btn-shot-lib-slice')!);
    expect(document.getElementById('btn-shot-rally')?.getAttribute('data-active')).toBe('true');
    expect(document.getElementById('rally-ready-shot-chip')?.textContent).toMatch(/Backhand slice/i);
    expect(document.getElementById('btn-choose-video')?.textContent).toMatch(/Open a rally video/i);
    // Zverev paused status must NOT appear in Rally mode
    expect(document.getElementById('zverev-demo-status-note')).toBeNull();

    // Upload a rally clip -> lands directly on RallyReviewScreen
    const clip1 = new File(['rally-1'], 'rally-point-1.mp4', { type: 'video/mp4' });
    fireEvent.change(document.getElementById('input-video-file')!, { target: { files: [clip1] } });
    await waitFor(() => expect(document.getElementById('rally-video')).toBeInTheDocument());

    const scrub = () => document.getElementById('rally-scrubber') as HTMLInputElement;

    const markAt = (sec: number, quickId: string) => {
      fireEvent.change(scrub(), { target: { value: String(sec) } });
      fireEvent.click(document.getElementById('btn-rally-mark-shot')!);
      fireEvent.click(document.getElementById(`btn-quick-shot-${quickId}`)!);
    };

    // Cancel a mark without adding anything
    fireEvent.change(scrub(), { target: { value: '3' } });
    fireEvent.click(document.getElementById('btn-rally-mark-shot')!);
    fireEvent.click(document.getElementById('btn-rally-cancel-mark')!);
    expect(document.getElementById('rally-shots-list')).toBeNull();

    // Mark 5 shots INCLUDING an out-of-order earlier shot and 2 forehands
    markAt(14, 'volley');
    markAt(5, 'forehand');
    markAt(11, 'forehand');
    markAt(2, 'serve');
    markAt(8, 'backhand');
    // Add a 6th mistake shot to delete
    markAt(18, 'overhead');

    const rows = document.querySelectorAll('#rally-shots-list > li');
    expect(rows.length).toBe(6);
    // Verify strictly chronological video order!
    const labelsInOrder = Array.from(rows).map((r) => r.textContent);
    expect(labelsInOrder[0]).toMatch(/0:02.*Serve/);
    expect(labelsInOrder[1]).toMatch(/0:05.*Forehand/);
    expect(labelsInOrder[2]).toMatch(/0:08.*Backhand/);
    expect(labelsInOrder[3]).toMatch(/0:11.*Forehand/);
    expect(labelsInOrder[4]).toMatch(/0:14.*Volley/);
    expect(labelsInOrder[5]).toMatch(/0:18.*Overhead smash/);

    // Delete the 6th mistake mark
    const deleteBtns = screen.getAllByTitle('Remove mark');
    fireEvent.click(deleteBtns[5]);
    expect(document.querySelectorAll('#rally-shots-list > li').length).toBe(5);

    // Edit Backhand at 0:08 -> Volley, then back to Backhand via More...
    const editBtns = screen.getAllByTitle('Edit label or move time');
    fireEvent.click(editBtns[2]);
    fireEvent.click(screen.getByText('More…'));
    expect(document.getElementById('all-shots-rally-panel')).toBeInTheDocument();
    fireEvent.click(document.getElementById('btn-expand-group-groundstrokes')!);
    fireEvent.click(document.getElementById('btn-shot-lib-slice')!);
    expect(document.querySelectorAll('#rally-shots-list > li')[2].textContent).toMatch(/0:08.*Backhand slice/);

    // Compact filters reflect ONLY marked shots: All 5, Forehand 2, Serve 1, Backhand slice 1, Volley 1
    expect(document.getElementById('btn-rally-filter-all')?.textContent).toMatch(/All 5/);
    expect(document.getElementById('btn-rally-filter-forehand')?.textContent).toMatch(/Forehand 2/);

    // Filter to Forehands -> only the 2 forehands appear, then restore All 5 without losing marks
    fireEvent.click(document.getElementById('btn-rally-filter-forehand')!);
    expect(document.querySelectorAll('#rally-shots-list > li').length).toBe(2);
    fireEvent.click(document.getElementById('btn-rally-watch-filtered')!);
    fireEvent.click(document.getElementById('btn-rally-next-shot')!);
    fireEvent.click(document.getElementById('btn-rally-filter-all')!);
    expect(document.querySelectorAll('#rally-shots-list > li').length).toBe(5);

    // Replacing video clears all prior marks cleanly so previous player's marks never carry over!
    const clip2 = new File(['rally-2'], 'rally-point-2.mp4', { type: 'video/mp4' });
    fireEvent.change(document.getElementById('input-rally-replace-file')!, { target: { files: [clip2] } });
    await waitFor(() => expect(document.getElementById('rally-shots-list')).toBeNull());
  });
});
