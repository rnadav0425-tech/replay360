import {
  buildPlainEnglishSummary,
  buildServeCoachingGuidance,
} from '../coaching/evidenceInterpreter';
import type { ConsistencyReport } from '../analysis/consistencyAnalyzer';
import type { PracticeSetComparisonSummary } from '../analysis/practiceSetComparison';
import type { ForehandPracticeSetSummary } from '../analysis/forehandPracticeSet';
import type { PracticeServeSlot, ServeResultTag, ServeTimingAnalysis } from '../types/analysis';
import type { ForehandSwingAttempt } from '../types/forehand';

export interface RecapImageAsset {
  label: string;
  timestampText: string;
  provenanceText: string;
  dataUrl: string;
  width: number;
  height: number;
}

export interface RecapLayoutBlock {
  kind: 'header' | 'title' | 'paragraph' | 'images' | 'serves' | 'footer';
  y: number;
  height: number;
  lines?: string[];
  rects?: Array<{
    x: number;
    y: number;
    drawX: number;
    drawY: number;
    drawW: number;
    drawH: number;
    boxW: number;
    boxH: number;
    asset: RecapImageAsset;
  }>;
}

export interface SingleServeRecapInput {
  analysis: ServeTimingAnalysis;
  resultTag?: ServeResultTag | null;
  includeImages: boolean;
  /** Never export unapproved or reference pro frames */
  isReferenceClip?: boolean;
}

export interface PracticeSetRecapInput {
  slots: Array<PracticeServeSlot | null>;
  report: ConsistencyReport;
  includeImages: boolean;
  /** When exporting a Next set while a First set exists, pass followUpComparison so cross-set duplicates stay excluded */
  followUpComparison?: PracticeSetComparisonSummary | null;
}

export interface PracticeRecapTextModel {
  title: string;
  subtitle: string;
  findingHeadline: string;
  findingDetail: string;
  provenanceLine: string;
  caveatLine: string | null;
  nextCheck: string;
  serveLines: string[];
  plainTextSummary: string;
}

/**
 * Pure aspect-preserving box fit (object-fit: contain).
 * Never stretches tall portrait frames into landscape rectangles or crops off wrists/shoes!
 */
export function fitAspectPreservingRect(
  srcWidth: number,
  srcHeight: number,
  boxWidth: number,
  boxHeight: number,
): { drawW: number; drawH: number; offsetX: number; offsetY: number } {
  const safeSrcW = Math.max(1, srcWidth);
  const safeSrcH = Math.max(1, srcHeight);
  const safeBoxW = Math.max(1, boxWidth);
  const safeBoxH = Math.max(1, boxHeight);

  const scale = Math.min(safeBoxW / safeSrcW, safeBoxH / safeSrcH);
  const drawW = Math.max(1, Math.round(safeSrcW * scale));
  const drawH = Math.max(1, Math.round(safeSrcH * scale));
  const offsetX = Math.round((safeBoxW - drawW) / 2);
  const offsetY = Math.round((safeBoxH - drawH) / 2);
  return { drawW, drawH, offsetX, offsetY };
}

/**
 * Measures and wraps text cleanly by actual pixel width (using ctx.measureText when available
 * or an accurate fallback width estimator) so important caveats are NEVER truncated mid-sentence.
 */
export function wrapMeasuredText(
  text: string,
  maxWidthPx: number,
  measureWidth: (str: string) => number,
): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (measureWidth(candidate) <= maxWidthPx || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Builds the privacy-safe text model for a single-serve practice recap (no filenames or identifiers).
 */
export function buildSingleServeRecapText(input: SingleServeRecapInput): PracticeRecapTextModel {
  const summary = buildPlainEnglishSummary(input.analysis);
  const guidance = buildServeCoachingGuidance(input.analysis, input.resultTag);
  const toss = input.analysis.tossWristPeak;
  const leg = input.analysis.legExtensionOnset;

  const tossState = !toss.detected
    ? 'Tossing hand: not verified'
    : `Tossing hand: ${toss.timestampSec?.toFixed(2)}s (${toss.origin === 'user_adjusted' ? 'marked by you' : 'estimated'})`;
  const legState = !leg.detected
    ? 'Knees: not verified'
    : `Knees: ${leg.timestampSec?.toFixed(2)}s (${leg.origin === 'user_adjusted' ? 'marked by you' : 'estimated'})`;

  const provenanceParts = [tossState, legState];
  if (guidance.manualCorrectionNote) {
    provenanceParts.push(guidance.manualCorrectionNote);
  }
  const provenanceLine = provenanceParts.join(' · ');
  const caveatLine = guidance.speedCaveat ?? null;
  const nextCheck = `${guidance.exerciseTitle}: ${guidance.nextRecordingCheck}`;

  const plainLines = [
    'Replay 360 — Serve Practice Recap (On-Device)',
    `Finding: ${summary.headline}`,
    guidance.observation,
    `Checkpoints: ${provenanceLine}`,
    caveatLine ? `Note: ${caveatLine}` : null,
    `Next check: ${nextCheck}`,
  ].filter(Boolean) as string[];

  return {
    title: 'Serve Practice Recap',
    subtitle: 'Created locally on your device · No video or filename included',
    findingHeadline: summary.headline,
    findingDetail: guidance.observation,
    provenanceLine,
    caveatLine,
    nextCheck,
    serveLines: [],
    plainTextSummary: plainLines.join('\n'),
  };
}

/**
 * Builds the privacy-safe text model for a 3-serve practice set recap.
 */
export function buildPracticeSetRecapText(input: PracticeSetRecapInput): PracticeRecapTextModel {
  const { slots, followUpComparison } = input;
  const effectiveReport = followUpComparison ? followUpComparison.cleanNextReport : input.report;
  const filled = slots.filter((s): s is PracticeServeSlot => s !== null);

  const serveLines = filled.map((slot) => {
    const crossDup = followUpComparison?.crossSetDuplicates.find(
      (d) => d.nextSlotIndex === slot.slotIndex,
    );
    if (crossDup) {
      return `${slot.label}: Excluded duplicate of ${crossDup.baselineLabel} (not counted as fresh practice)`;
    }
    const visible = effectiveReport.visibleOrderServes.find((v) => v.slotIndex === slot.slotIndex);
    const excluded = effectiveReport.excludedServes.find((e) => e.slotIndex === slot.slotIndex);
    const tagStr =
      slot.resultTag && slot.resultTag !== 'not_sure'
        ? ` · Marked ${slot.resultTag} (player-entered)`
        : '';
    if (visible) {
      const orderStr =
        visible.orderClass === 'knees_after_toss'
          ? 'hand first'
          : visible.orderClass === 'knees_before_toss'
            ? 'knees first'
            : 'too close to separate';
      const speedSuffix = !visible.isTimingEligible
        ? visible.recordingSpeed === 'slow_motion'
          ? ', order only (slow motion)'
          : ', order only (speed not confirmed)'
        : '';
      const manualSuffix = visible.isManual ? ', includes your mark' : '';
      return `${slot.label}: ${orderStr}${manualSuffix}${speedSuffix}${tagStr}`;
    }
    if (excluded?.reasonKind === 'duplicate_serve' || excluded?.reasonKind === 'possible_duplicate') {
      return `${slot.label}: Excluded duplicate of ${excluded.duplicateOfLabel ?? 'another serve'}`;
    }
    if (excluded?.reasonKind === 'no_person') {
      return `${slot.label}: No player body detected${tagStr}`;
    }
    if (excluded?.reasonKind === 'non_forward_sequence') {
      return `${slot.label}: Skipped or non-continuous frames${tagStr}`;
    }
    if (excluded?.missingLeg && !excluded.missingToss) {
      return `${slot.label}: Knees not clearly visible${tagStr}`;
    }
    if (excluded?.missingToss && !excluded.missingLeg) {
      return `${slot.label}: Tossing hand not clearly visible${tagStr}`;
    }
    return `${slot.label}: Not verified (missing body checkpoint)${tagStr}`;
  });

  const badgeParts = [effectiveReport.orderBadgeLabel];
  if (effectiveReport.timingBadgeLabel) badgeParts.push(effectiveReport.timingBadgeLabel);
  if (followUpComparison) {
    badgeParts.push(`${followUpComparison.totalDistinctAttempts} distinct attempts across 2 sets`);
  }
  const badgeSummary = badgeParts.join(' · ');
  const nextCheck = effectiveReport.nextCheckSuggestion;
  const findingHeadline = followUpComparison
    ? followUpComparison.combinedHeadline
    : effectiveReport.summaryHeadline;
  const findingDetail = followUpComparison
    ? [followUpComparison.pairSelectionReason, followUpComparison.timingNote]
        .filter(Boolean)
        .join(' ')
    : effectiveReport.summarySentence;
  const caveatLine = followUpComparison
    ? followUpComparison.caveatLine
    : effectiveReport.caveatLine;

  const plainLines = [
    `Replay 360 — Practice Set Recap (${badgeSummary})`,
    `Answer: ${findingHeadline}`,
    findingDetail,
    ...serveLines,
    `Next check: ${nextCheck}`,
    caveatLine,
  ];

  return {
    title: followUpComparison
      ? `Two-Set Practice Recap (${followUpComparison.totalDistinctAttempts} distinct attempts)`
      : `Practice Set Recap (${effectiveReport.orderBadgeLabel})`,
    subtitle: 'Created locally on your device · No video or filename included',
    findingHeadline,
    findingDetail,
    provenanceLine: badgeSummary,
    caveatLine,
    nextCheck,
    serveLines,
    plainTextSummary: plainLines.join('\n'),
  };
}

export interface ForehandRecapInput {
  summary: ForehandPracticeSetSummary;
  includeImages: boolean;
}

/**
 * Builds the privacy-safe text model for a Forehand practice recap (no filenames or uploads).
 * Explicitly distinguishes player-marked contact frames & ball points from pose-model hip guides.
 */
export function buildForehandRecapText(input: ForehandRecapInput): PracticeRecapTextModel {
  const { summary } = input;
  const ref = summary.reference;

  const formatSwingLine = (
    swing: ForehandSwingAttempt,
    roleNote: string,
  ): string => {
    const markDesc =
      swing.contactMark.kind === 'cannot_see'
        ? 'contact not visible'
        : swing.contactMark.kind === 'between_frames'
          ? `marked between ${swing.contactMark.timestampSec.toFixed(2)}s–${(swing.contactMark.intervalEndSec ?? swing.contactMark.timestampSec).toFixed(2)}s`
          : `marked at ${swing.contactMark.timestampSec.toFixed(2)}s`;
    const ballDesc = swing.contactMark.ballPoint ? ', ball point marked by you' : '';
    const hipDesc = swing.poseSnapshot.available ? ', hip guide (pose model)' : ', no hip guide';
    const tagDesc =
      swing.resultTag && swing.resultTag !== 'not_sure'
        ? ` · Result: ${swing.resultTag} (player-entered)`
        : '';
    return `${swing.label} (${roleNote}): ${markDesc}${ballDesc}${hipDesc}${tagDesc}`;
  };

  const serveLines = [
    formatSwingLine(ref, 'My reference'),
    ...summary.followUps.map((f) => formatSwingLine(f.swing, f.shortTag)),
  ];

  const provenanceLine =
    'Contact frames & ball points: Marked by you · Vertical hip guides: On-device pose model (2D camera view only)';
  const anyUnconfirmedSpeed = [ref, ...summary.followUps.map((f) => f.swing)].some(
    (s) => s.recordingSpeed !== 'normal',
  );
  const caveatLine = anyUnconfirmedSpeed
    ? 'Original recording speed was not confirmed on every clip; comparisons reflect visual frame alignment in this camera view.'
    : '2D side-view frame comparison only (no 3D ball speed, spin, or racket-path tracking).';

  const plainLines = [
    `Replay 360 — Forehand Practice Recap (${summary.distinctFollowUpCount} follow-up${summary.distinctFollowUpCount === 1 ? '' : 's'} vs ${ref.label})`,
    `Takeaway: ${summary.headline}`,
    summary.detail,
    ...serveLines,
    `Provenance: ${provenanceLine}`,
    `Next check: ${summary.nextPracticeQuestion}`,
    `Note: ${caveatLine}`,
  ];

  return {
    title: 'Forehand Practice Recap',
    subtitle: 'Created locally on your device · No video or filename included',
    findingHeadline: summary.headline,
    findingDetail: summary.detail,
    provenanceLine,
    caveatLine,
    nextCheck: summary.nextPracticeQuestion,
    serveLines,
    plainTextSummary: plainLines.join('\n'),
  };
}

export interface RenderedRecapResult {
  ok: true;
  dataUrl: string;
  blob: Blob | null;
  width: number;
  height: number;
  includedImagesCount: number;
  textSummary: string;
}

export interface FailedRecapResult {
  ok: false;
  errorMessage: string;
  textSummary: string;
}

export type RecapRenderOutcome = RenderedRecapResult | FailedRecapResult;

function loadHtmlImage(dataUrl: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export interface RenderRecapDeps {
  loadImage?: (dataUrl: string) => Promise<{ width: number; height: number; element?: HTMLImageElement } | null>;
  canvasToBlob?: (canvas: HTMLCanvasElement) => Promise<Blob | null>;
}

/**
 * Renders a crisp, dynamic-height, aspect-preserving PNG recap card on an offscreen canvas.
 * - Never truncates observations or caveats with fixed character slices.
 * - Never stretches tall portrait frames into fixed landscape rectangles (uses fitAspectPreservingRect).
 * - Never silently swallows canvas conversion errors; returns a structured failure with retry/text fallback.
 */
export async function renderPracticeRecapCard(params: {
  textModel: PracticeRecapTextModel;
  images: Array<{ label: string; timestampText: string; provenanceText: string; dataUrl: string }>;
  includeImages: boolean;
  isReferenceClip?: boolean;
  canvasWidth?: number;
  deps?: RenderRecapDeps;
}): Promise<RecapRenderOutcome> {
  const { textModel, images, includeImages, isReferenceClip = false, canvasWidth = 960, deps } = params;
  const padX = 44;
  const contentWidth = canvasWidth - padX * 2;

  // Never export unapproved / professional reference frames
  const allowedImages = includeImages && !isReferenceClip ? images.filter((i) => Boolean(i.dataUrl)) : [];

  const loadedAssets: Array<{
    meta: (typeof allowedImages)[number];
    width: number;
    height: number;
    element?: HTMLImageElement;
  }> = [];

  for (const item of allowedImages) {
    const loaded = deps?.loadImage
      ? await deps.loadImage(item.dataUrl)
      : await loadHtmlImage(item.dataUrl).then((el) =>
          el ? { width: el.naturalWidth || el.width || 480, height: el.naturalHeight || el.height || 360, element: el } : null,
        );
    if (loaded) {
      loadedAssets.push({ meta: item, width: loaded.width, height: loaded.height, element: loaded.element });
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = canvasWidth;
  const measureCtx = canvas.getContext('2d');
  if (!measureCtx) {
    return {
      ok: false,
      errorMessage: 'Your browser could not create a drawing canvas for the recap image. Copy the text recap instead.',
      textSummary: textModel.plainTextSummary,
    };
  }

  const measureWithFont = (font: string) => (str: string) => {
    measureCtx.font = font;
    const measured = measureCtx.measureText(str).width;
    // jsdom mock measureText can return 0 — fall back to realistic average glyph width
    if (measured > 0) return measured;
    const sizeMatch = font.match(/(\d+)px/);
    const px = sizeMatch ? Number(sizeMatch[1]) : 16;
    return str.length * px * 0.56;
  };

  const headlineFont = '700 28px Inter, system-ui, sans-serif';
  const bodyFont = '400 18px Inter, system-ui, sans-serif';
  const metaFont = '500 15px Inter, system-ui, sans-serif';

  const headlineLines = wrapMeasuredText(textModel.findingHeadline, contentWidth, measureWithFont(headlineFont));
  const detailLines = wrapMeasuredText(textModel.findingDetail, contentWidth, measureWithFont(bodyFont));
  const provenanceLines = wrapMeasuredText(textModel.provenanceLine, contentWidth, measureWithFont(metaFont));
  const caveatLines = textModel.caveatLine
    ? wrapMeasuredText(textModel.caveatLine, contentWidth, measureWithFont(metaFont))
    : [];
  const nextLines = wrapMeasuredText(`Next check: ${textModel.nextCheck}`, contentWidth, measureWithFont(bodyFont));
  const wrappedServeLines = textModel.serveLines.flatMap((line) =>
    wrapMeasuredText(`• ${line}`, contentWidth, measureWithFont(metaFont)),
  );

  // Compute dynamic total height so NOTHING is ever cut off!
  let cursorY = 42;
  cursorY += 56; // brand header + subtitle
  cursorY += headlineLines.length * 36 + 14;
  cursorY += detailLines.length * 26 + 14;
  cursorY += provenanceLines.length * 22 + 10;
  if (caveatLines.length > 0) {
    cursorY += caveatLines.length * 22 + 14;
  }
  if (wrappedServeLines.length > 0) {
    cursorY += wrappedServeLines.length * 22 + 18;
  }

  // Aspect-preserving image row (grows taller when images are portrait!)
  const imageCols = loadedAssets.length === 1 ? 1 : 2;
  const imageGap = 20;
  const boxW = Math.floor((contentWidth - imageGap * (imageCols - 1)) / imageCols);
  const hasPortrait = loadedAssets.some((a) => a.height > a.width * 1.05);
  const boxH = hasPortrait ? 320 : 230;
  const imageSectionHeight = loadedAssets.length > 0 ? boxH + 54 : 0;
  cursorY += imageSectionHeight;

  cursorY += nextLines.length * 26 + 24;
  cursorY += 46; // footer
  const totalHeight = Math.max(360, cursorY);

  canvas.width = canvasWidth;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      ok: false,
      errorMessage: 'Canvas rendering context was unavailable. Copy the text recap or retry.',
      textSummary: textModel.plainTextSummary,
    };
  }

  // Background
  ctx.fillStyle = '#0B0D10';
  ctx.fillRect(0, 0, canvasWidth, totalHeight);
  ctx.strokeStyle = '#252C36';
  ctx.lineWidth = 2;
  ctx.strokeRect(14, 14, canvasWidth - 28, totalHeight - 28);

  let y = 52;
  ctx.fillStyle = '#D4FF2A';
  ctx.font = '700 18px Inter, system-ui, sans-serif';
  ctx.fillText(`REPLAY 360 · ${textModel.title.toUpperCase()}`, padX, y);
  y += 24;
  ctx.fillStyle = '#8D9AA8';
  ctx.font = '400 13.5px Inter, system-ui, sans-serif';
  ctx.fillText(textModel.subtitle, padX, y);
  y += 38;

  // Headline
  ctx.fillStyle = '#F2F5F8';
  ctx.font = headlineFont;
  for (const line of headlineLines) {
    ctx.fillText(line, padX, y);
    y += 36;
  }
  y += 8;

  // Observation
  ctx.fillStyle = '#CBD5E1';
  ctx.font = bodyFont;
  for (const line of detailLines) {
    ctx.fillText(line, padX, y);
    y += 26;
  }
  y += 10;

  // Provenance
  ctx.fillStyle = '#94A3B8';
  ctx.font = metaFont;
  for (const line of provenanceLines) {
    ctx.fillText(line, padX, y);
    y += 22;
  }
  y += 8;

  // Caveat (never truncated!)
  if (caveatLines.length > 0) {
    ctx.fillStyle = '#FBBF24';
    ctx.font = metaFont;
    for (const line of caveatLines) {
      ctx.fillText(line, padX, y);
      y += 22;
    }
    y += 12;
  }

  // Optional 3-serve lines
  if (wrappedServeLines.length > 0) {
    ctx.fillStyle = '#E2E8F0';
    ctx.font = metaFont;
    for (const line of wrappedServeLines) {
      ctx.fillText(line, padX, y);
      y += 22;
    }
    y += 14;
  }

  // Aspect-preserving checkpoint images
  if (loadedAssets.length > 0) {
    for (let i = 0; i < loadedAssets.length; i += 1) {
      const asset = loadedAssets[i];
      const boxX = padX + i * (boxW + imageGap);
      ctx.fillStyle = '#12161D';
      ctx.fillRect(boxX, y, boxW, boxH);
      ctx.strokeStyle = '#2B3440';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(boxX, y, boxW, boxH);

      const fit = fitAspectPreservingRect(asset.width, asset.height, boxW, boxH);
      if (asset.element) {
        ctx.drawImage(
          asset.element,
          boxX + fit.offsetX,
          y + fit.offsetY,
          fit.drawW,
          fit.drawH,
        );
      }

      ctx.fillStyle = '#F2F5F8';
      ctx.font = '600 14px Inter, system-ui, sans-serif';
      ctx.fillText(
        `${asset.meta.label} · ${asset.meta.timestampText} (${asset.meta.provenanceText})`,
        boxX,
        y + boxH + 22,
      );
    }
    y += boxH + 46;
  }

  // Next check
  ctx.fillStyle = '#D4FF2A';
  ctx.font = '600 17px Inter, system-ui, sans-serif';
  for (const line of nextLines) {
    ctx.fillText(line, padX, y);
    y += 25;
  }

  // Footer
  ctx.fillStyle = '#64748B';
  ctx.font = '400 13px Inter, system-ui, sans-serif';
  ctx.fillText(
    'Generated privately on your device · You choose if or where to save or share this image.',
    padX,
    totalHeight - 24,
  );

  try {
    const blob = deps?.canvasToBlob
      ? await deps.canvasToBlob(canvas)
      : await new Promise<Blob | null>((resolve) => {
          if (typeof canvas.toBlob === 'function') {
            canvas.toBlob((b) => resolve(b), 'image/png');
          } else {
            resolve(null);
          }
        });

    const dataUrl = canvas.toDataURL('image/png');
    if (!dataUrl || !dataUrl.startsWith('data:image/')) {
      return {
        ok: false,
        errorMessage: 'Browser could not convert the recap canvas into an image. Copy the text recap or try again.',
        textSummary: textModel.plainTextSummary,
      };
    }
    if (deps?.canvasToBlob && blob === null) {
      return {
        ok: false,
        errorMessage: 'Browser could not export the PNG file (canvas conversion returned empty). Open the preview image to save manually or copy the text recap.',
        textSummary: textModel.plainTextSummary,
      };
    }

    return {
      ok: true,
      dataUrl,
      blob,
      width: canvasWidth,
      height: totalHeight,
      includedImagesCount: loadedAssets.length,
      textSummary: textModel.plainTextSummary,
    };
  } catch (err) {
    return {
      ok: false,
      errorMessage:
        err instanceof Error
          ? `Could not export recap image: ${err.message}`
          : 'Could not export recap image. Copy the text recap or try again.',
      textSummary: textModel.plainTextSummary,
    };
  }
}
