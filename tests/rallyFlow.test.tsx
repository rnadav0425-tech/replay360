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
  await Promise.all([
    import('../src/components/RallyReviewScreen'),
    import('../src/components/ForehandReviewScreen'),
    import('../src/components/ForehandCompareScreen'),
  ]);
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
    // After 1st forehand, show quiet hint instead of a disabled button
    expect(document.getElementById('rally-forehand-hint')?.textContent).toMatch(
      /Mark one more forehand to compare/i,
    );
    expect(document.getElementById('btn-rally-compare-forehands')).toBeNull();

    markAt(11, 'forehand');
    // After 2nd forehand, one clear "Compare forehands" action appears!
    expect(document.getElementById('btn-rally-compare-forehands')?.textContent).toMatch(
      /Compare forehands/i,
    );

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

    // Edit Backhand at 0:08 -> Backhand slice via More...
    const editBtns = screen.getAllByTitle('Edit label or move time');
    fireEvent.click(editBtns[2]);
    fireEvent.click(screen.getByText('More…'));
    expect(document.getElementById('all-shots-rally-panel')).toBeInTheDocument();
    fireEvent.click(document.getElementById('btn-expand-group-groundstrokes')!);
    fireEvent.click(document.getElementById('btn-shot-lib-slice')!);
    expect(document.querySelectorAll('#rally-shots-list > li')[2].textContent).toMatch(
      /0:08.*Backhand slice/,
    );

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
    fireEvent.change(document.getElementById('input-rally-replace-file')!, {
      target: { files: [clip2] },
    });
    await waitFor(() => expect(document.getElementById('rally-shots-list')).toBeNull());
  });

  it('compares two forehands from Rally through 2-step guided review and returns to Rally with all marks, filter, and standalone Forehand session intact', async () => {
    render(<App />);

    // First start a standalone Forehand session to verify Rally comparison NEVER overwrites it
    fireEvent.click(document.getElementById('btn-shot-forehand')!);
    const standaloneClip = new File(['standalone-fh'], 'standalone-fh.mp4', { type: 'video/mp4' });
    fireEvent.change(document.getElementById('input-video-file')!, {
      target: { files: [standaloneClip] },
    });
    await waitFor(() => expect(document.getElementById('forehand-video')).toBeInTheDocument());

    // Switch to Rally via Start and open a rally clip
    fireEvent.click(document.getElementById('btn-forehand-new-video')!);
    fireEvent.click(document.getElementById('btn-shot-rally')!);
    const rallyClip = new File(['rally-cmp'], 'rally-point.mp4', { type: 'video/mp4' });
    fireEvent.change(document.getElementById('input-video-file')!, {
      target: { files: [rallyClip] },
    });
    await waitFor(() => expect(document.getElementById('rally-video')).toBeInTheDocument());

    const scrub = () => document.getElementById('rally-scrubber') as HTMLInputElement;
    const markAt = (sec: number, quickId: string) => {
      fireEvent.change(scrub(), { target: { value: String(sec) } });
      fireEvent.click(document.getElementById('btn-rally-mark-shot')!);
      fireEvent.click(document.getElementById(`btn-quick-shot-${quickId}`)!);
    };

    // Mark Serve, Forehand (0:05), Backhand, Forehand (0:14), Volley (5 mixed shots)
    markAt(2, 'serve');
    markAt(5, 'forehand');
    markAt(9, 'backhand');
    markAt(14, 'forehand');
    markAt(18, 'volley');

    // Also test non-eligible Forehand volley does NOT trigger 3+ forehand picker
    expect(document.getElementById('rally-forehand-picker')).toBeNull();
    expect(document.getElementById('btn-rally-compare-forehands')?.textContent).toMatch(
      /Compare forehands · 0:05 & 0:14/,
    );

    // Filter to Forehands before comparing so we can verify activeFilterId survives round-trip
    fireEvent.click(document.getElementById('btn-rally-filter-forehand')!);
    expect(document.querySelectorAll('#rally-shots-list > li').length).toBe(2);

    // Launch guided 2-forehand comparison -> opens Forehand 1 as bookmark (NOT confirmed contact)
    fireEvent.click(document.getElementById('btn-rally-compare-forehands')!);
    await waitFor(() => expect(document.getElementById('forehand-main-headline')).toBeInTheDocument());
    expect(document.getElementById('forehand-main-headline')?.textContent).toMatch(
      /We opened near your mark \(0:05\)/i,
    );
    expect(document.getElementById('btn-back-to-rally')).toBeInTheDocument();
    expect(document.getElementById('btn-rally-compare-next')).toBeDisabled();

    // Confirm Forehand 1 frame -> Review second forehand unlocks
    fireEvent.click(document.getElementById('btn-mark-near-contact')!);
    await waitFor(() =>
      expect(document.getElementById('btn-rally-compare-next')).not.toBeDisabled(),
    );
    fireEvent.click(document.getElementById('btn-rally-compare-next')!);

    // Step 2: Forehand 2 opens near 0:14 without assuming direction
    await waitFor(() =>
      expect(document.getElementById('forehand-main-headline')?.textContent).toMatch(
        /We opened near your mark \(0:14\)/i,
      ),
    );
    expect(document.getElementById('forehand-inline-direction')).toBeInTheDocument();
    fireEvent.click(document.getElementById('btn-mark-near-contact')!);
    await waitFor(() =>
      expect(document.getElementById('btn-rally-compare-open')).not.toBeDisabled(),
    );
    fireEvent.click(document.getElementById('btn-rally-compare-open')!);

    // Guided comparison screen opens with Back to rally and WITHOUT standalone 4-swing strip!
    await waitFor(() =>
      expect(document.getElementById('forehand-compare-headline')).toBeInTheDocument(),
    );
    expect(document.getElementById('btn-compare-back-to-rally')).toBeInTheDocument();
    expect(document.getElementById('forehand-attempt-strip')).toBeNull();

    // Return to Rally -> exact marks (5 total, Forehand filter preserved) stay intact!
    fireEvent.click(document.getElementById('btn-compare-back-to-rally')!);
    await waitFor(() => expect(document.getElementById('rally-video')).toBeInTheDocument());
    expect(document.getElementById('btn-rally-filter-forehand')?.getAttribute('data-active')).toBe(
      'true',
    );
    expect(document.querySelectorAll('#rally-shots-list > li').length).toBe(2);
    fireEvent.click(document.getElementById('btn-rally-filter-all')!);
    expect(document.querySelectorAll('#rally-shots-list > li').length).toBe(5);

    // Add a 3rd forehand earlier (0:03) -> 3+ chooser appears; pick nonconsecutive 0:03 & 0:14 and cancel halfway
    markAt(3, 'forehand');
    expect(document.getElementById('rally-forehand-picker')).toBeInTheDocument();
    const fhChoiceBtns = document.querySelectorAll<HTMLButtonElement>('.rally-forehand-choice');
    expect(fhChoiceBtns.length).toBe(3);
    // Deselect default 0:05 and pick 0:03 (leaving 0:03 & 0:14 selected)
    fireEvent.click(fhChoiceBtns[1]); // toggle off 0:05
    fireEvent.click(fhChoiceBtns[0]); // toggle on 0:03
    expect(document.getElementById('btn-rally-compare-forehands')?.textContent).toMatch(
      /0:03 & 0:14/,
    );
    fireEvent.click(document.getElementById('btn-rally-compare-forehands')!);
    await waitFor(() =>
      expect(document.getElementById('forehand-main-headline')?.textContent).toMatch(/0:03/),
    );
    // Cancel halfway via Back to rally -> all 6 marks intact!
    fireEvent.click(document.getElementById('btn-back-to-rally')!);
    await waitFor(() => expect(document.getElementById('rally-video')).toBeInTheDocument());
    expect(document.querySelectorAll('#rally-shots-list > li').length).toBe(6);

    // Verify standalone Forehand session was NEVER overwritten by the Rally comparison
    fireEvent.click(document.getElementById('btn-rally-back-start')!);
    fireEvent.click(document.getElementById('btn-shot-forehand')!);
    expect(document.getElementById('btn-resume-forehand-session')).toBeInTheDocument();
  });
});

