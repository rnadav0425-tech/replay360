import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Columns2,
  Crosshair,
  Eye,
  EyeOff,
  Film,
  FlipHorizontal2,
  HelpCircle,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Star,
  Target,
  Undo2,
  Upload,
  ZoomIn,
} from 'lucide-react';
import { formatRallyTimestamp } from '../data/shotLibrary';
import {
  computeEdgeSafeLoupeGeometry,
  evaluateForehandPosition,
  getUprightVideoAspect,
  isBallPointBoundToMark,
  mapClientPointToVideoNorm,
  mapVideoNormToContainerPct,
  setForehandBallPoint,
  updateForehandContactMark,
  updateForehandDominantHand,
  updateForehandOrientation,
} from '../analysis/forehandAnalyzer';
import {
  buildDecodedFrameId,
  detectForehandPoseAtMark,
  extractForehandAdjacentFrames,
} from '../analysis/forehandPoseHelper';
import type {
  ForehandAdjacentFrame,
  ForehandPoseSnapshot,
  ForehandSwingAttempt,
  HittingDirection,
} from '../types/forehand';
import type { DominantHand, RecordingSpeedScale, ServeResultTag } from '../types/analysis';

export interface RallyForehandReviewContext {
  step: 'review_first' | 'review_second';
  bookmarkTimeSec: number;
  otherForehandLabel: string;
  otherForehandConfirmed: boolean;
  onPrimaryContinue: () => void;
  onBackToRally: () => void;
}

interface ForehandReviewScreenProps {
  swing: ForehandSwingAttempt;
  hasSecondSwing: boolean;
  /** Optional caption when marking Swing B or another follow-up swing */
  isMarkingSecondSwing?: boolean;
  onUpdateSwing: (updated: ForehandSwingAttempt) => void;
  onCompareAnotherFromFile: (file: File) => void;
  onCompareAnotherFromSameVideo: () => void;
  onOpenCompare: () => void;
  onCancelSecondSwing?: () => void;
  onNewVideo: () => void;
  /** Optional slot for M3.0 multi-swing attempt strip rendered directly below the player */
  attemptStripNode?: React.ReactNode;
  /** Optional context when reviewing 2 forehands launched directly from Rally Review */
  rallyCompareContext?: RallyForehandReviewContext;
}

const SPEED_OPTIONS = [0.25, 0.5, 1] as const;
const ZOOM_OPTIONS = [1, 1.75, 2.5] as const;
const RESULT_TAG_OPTIONS: Array<{ id: ServeResultTag; label: string }> = [
  { id: 'in', label: 'In' },
  { id: 'net', label: 'Net' },
  { id: 'long', label: 'Long' },
  { id: 'wide', label: 'Wide' },
  { id: 'not_sure', label: 'Not sure' },
];

const EMPTY_POSE_SNAPSHOT: ForehandPoseSnapshot = {
  available: false,
  status: 'skipped_manual_only',
  poseTimestampSec: null,
  timeDeltaFromMarkMs: null,
  boundFrameId: null,
  isExactFrameMatch: false,
  analyzedHand: undefined,
  hipMidpointNormX: null,
  hipMidpointNormY: null,
  torsoHeightNorm: null,
  hipSpanNormX: null,
  shoulderSpanNormX: null,
  hipVisibility: 0,
  hittingWristBefore: null,
  hittingWristAtMark: null,
  hittingWristAfter: null,
  reasonIfUnavailable: 'Mark your near-contact frame to run optional on-device hip guidance.',
};

function computeVideoFrameSignature(v: HTMLVideoElement): {
  dataUrl: string | null;
  pixelSig: string;
} {
  if (v.readyState < 2 || v.videoWidth === 0 || v.videoHeight === 0) {
    return { dataUrl: null, pixelSig: 'unloaded' };
  }
  try {
    const cw = 320;
    const ch = Math.max(120, Math.round((v.videoHeight / v.videoWidth) * cw));
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const ctx = c.getContext('2d');
    if (!ctx) return { dataUrl: null, pixelSig: 'nocontext' };
    ctx.drawImage(v, 0, 0, cw, ch);
    const dataUrl = c.toDataURL('image/jpeg', 0.78);
    // Compact pixel signature for decoded-frame identity
    const sample = ctx.getImageData(0, 0, cw, ch).data;
    let sig = '';
    const sx = Math.max(1, Math.floor(cw / 6));
    const sy = Math.max(1, Math.floor(ch / 4));
    for (let y = 0; y < ch; y += sy) {
      for (let x = 0; x < cw; x += sx) {
        const idx = (y * cw + x) * 4;
        sig += `${sample[idx] >> 3},${sample[idx + 1] >> 3},${sample[idx + 2] >> 3};`;
      }
    }
    return { dataUrl, pixelSig: sig };
  } catch {
    return { dataUrl: null, pixelSig: 'capture_err' };
  }
}

function waitForVideoSeek(v: HTMLVideoElement, targetSec: number, timeoutMs = 450): Promise<number> {
  return new Promise<number>((resolve) => {
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : targetSec;
    const clamped = Math.max(0, Math.min(dur, targetSec));
    if (Math.abs(v.currentTime - clamped) < 0.0004 && v.readyState >= 2) {
      resolve(Number(v.currentTime.toFixed(6)));
      return;
    }
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      v.removeEventListener('seeked', onSeeked);
      const t = Number.isFinite(v.currentTime) ? v.currentTime : clamped;
      resolve(Number(t.toFixed(6)));
    };
    const onSeeked = () => done();
    const timer = window.setTimeout(done, timeoutMs);
    v.addEventListener('seeked', onSeeked, { once: true });
    try {
      v.currentTime = clamped;
    } catch {
      done();
    }
  });
}

export function ForehandReviewScreen({
  swing,
  hasSecondSwing,
  isMarkingSecondSwing = false,
  onUpdateSwing,
  onCompareAnotherFromFile,
  onCompareAnotherFromSameVideo,
  onOpenCompare,
  onCancelSecondSwing,
  onNewVideo,
  attemptStripNode,
  rallyCompareContext,
}: ForehandReviewScreenProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const secondFileInputRef = useRef<HTMLInputElement | null>(null);
  const poseRunIdRef = useRef(0);
  const stripRunIdRef = useRef(0);
  const seekTokenRef = useRef(0);
  const poseAbortRef = useRef<AbortController | null>(null);
  const stripAbortRef = useRef<AbortController | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(0.5);
  const [zoomLevel, setZoomLevel] = useState<(typeof ZOOM_OPTIONS)[number]>(1);
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(
    swing.contactMark.timestampSec || swing.trimWindow.startSec,
  );
  const [displayedFrameId, setDisplayedFrameId] = useState<string | null>(
    swing.contactMark.frameId ?? null,
  );
  const [hasConfirmedMark, setHasConfirmedMark] = useState<boolean>(
    Boolean(
      swing.contactMark.thumbnailDataUrl ||
        swing.contactMark.kind === 'cannot_see' ||
        swing.contactMark.frameId,
    ),
  );
  const [adjacentFrames, setAdjacentFrames] = useState<ForehandAdjacentFrame[]>([]);
  const [estimatedStepSec, setEstimatedStepSec] = useState<number>(
    swing.estimatedFrameStepSec ?? 1 / 30,
  );
  const [stepPrecision, setStepPrecision] = useState<'exact_decoded' | 'approximate_seek'>(
    swing.frameStepPrecision ?? 'approximate_seek',
  );
  const [isExtractingStrip, setIsExtractingStrip] = useState(false);
  const [isCheckingPose, setIsCheckingPose] = useState(false);
  const [showGuides, setShowGuides] = useState(true);
  const [ballTapMode, setBallTapMode] = useState(false);
  const [ballInvalidatedNotice, setBallInvalidatedNotice] = useState(false);
  const [loupeState, setLoupeState] = useState<{
    active: boolean;
    normX: number;
    normY: number;
    placeRight: boolean;
  }>({ active: false, normX: 0.5, normY: 0.5, placeRight: true });
  const [whyOpen, setWhyOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [resultOpen, setResultOpen] = useState(false);
  const [swingWindowOpen, setSwingWindowOpen] = useState(false);
  const [containerAspect, setContainerAspect] = useState(16 / 9);
  const [stepFeedback, setStepFeedback] = useState<string | null>(null);

  const swingRef = useRef(swing);
  useEffect(() => {
    swingRef.current = swing;
  }, [swing]);

  // Reset local editor view cleanly when switching between swings (e.g., Reference vs Swing 2/3/4)
  useEffect(() => {
    poseAbortRef.current?.abort();
    stripAbortRef.current?.abort();
    setIsPlaying(false);
    setBallTapMode(false);
    setBallInvalidatedNotice(false);
    setStepFeedback(null);
    setZoomLevel(1);
    const targetT = swing.contactMark.timestampSec || swing.trimWindow.startSec;
    setCurrentTimeSec(targetT);
    setDisplayedFrameId(swing.contactMark.frameId ?? null);
    setHasConfirmedMark(
      Boolean(
        swing.contactMark.thumbnailDataUrl ||
          swing.contactMark.kind === 'cannot_see' ||
          swing.contactMark.frameId,
      ),
    );
    setAdjacentFrames([]);
    setEstimatedStepSec(swing.estimatedFrameStepSec ?? 1 / 30);
    setStepPrecision(swing.frameStepPrecision ?? 'approximate_seek');
    if (videoRef.current) {
      try {
        videoRef.current.pause();
        videoRef.current.currentTime = targetT;
      } catch {
        // ignore jsdom
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swing.id]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setContainerAspect(rect.width / rect.height);
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    return undefined;
  }, []);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = playbackRate;
  }, [playbackRate]);

  // Pause background video on tab hide and abort async jobs on unmount
  useEffect(() => {
    const onVis = () => {
      if (document.hidden && videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
        setIsPlaying(false);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      poseAbortRef.current?.abort();
      stripAbortRef.current?.abort();
    };
  }, []);

  // Keep playhead within trim window during playback
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onTimeUpdate = () => {
      const t = v.currentTime;
      setCurrentTimeSec(t);
      if (t >= swingRef.current.trimWindow.endSec - 0.015) {
        v.currentTime = swingRef.current.trimWindow.startSec;
      }
    };
    const onPlay = () => {
      setIsPlaying(true);
      setBallTapMode(false);
      setZoomLevel(1);
    };
    const onPause = () => {
      setIsPlaying(false);
      if (Number.isFinite(v.currentTime)) {
        setCurrentTimeSec(v.currentTime);
      }
    };
    v.addEventListener('timeupdate', onTimeUpdate);
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    return () => {
      v.removeEventListener('timeupdate', onTimeUpdate);
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
    };
  }, []);

  const extractStripAround = useCallback(
    async (centerTimeSec: number, forSwing: ForehandSwingAttempt) => {
      stripAbortRef.current?.abort();
      const ctrl = new AbortController();
      stripAbortRef.current = ctrl;
      const runId = ++stripRunIdRef.current;
      setIsExtractingStrip(true);

      try {
        const res = await extractForehandAdjacentFrames({
          videoUrl: forSwing.video.objectUrl,
          sourceKey: forSwing.video.sourceFingerprint,
          centerTimeSec,
          startSec: forSwing.trimWindow.startSec,
          endSec: forSwing.trimWindow.endSec,
          knownStepSec: forSwing.estimatedFrameStepSec ?? null,
          countEachSide: 3,
          signal: ctrl.signal,
        });
        if (stripRunIdRef.current === runId && !ctrl.signal.aborted) {
          setAdjacentFrames(res.frames);
          setEstimatedStepSec(res.estimatedFrameStepSec);
          setStepPrecision(res.precision);
          setIsExtractingStrip(false);
          if (
            swingRef.current.id === forSwing.id &&
            (swingRef.current.estimatedFrameStepSec !== res.estimatedFrameStepSec ||
              swingRef.current.frameStepPrecision !== res.precision)
          ) {
            onUpdateSwing({
              ...swingRef.current,
              estimatedFrameStepSec: res.estimatedFrameStepSec,
              frameStepPrecision: res.precision,
            });
          }
          return res;
        }
      } catch {
        if (stripRunIdRef.current === runId) {
          setIsExtractingStrip(false);
        }
      }
      return null;
    },
    [onUpdateSwing],
  );

  // Lightly populate nearby decoded frames when paused on initial load or after scrubbing
  // so Next / Prev immediately step through real presentation-order frames (60/120/240fps/VFR)!
  useEffect(() => {
    if (isPlaying || !swing.video.objectUrl) return;
    // Skip re-extract if currentTimeSec is already well inside our cached adjacent frame span
    const uniqueFrames = adjacentFrames.filter((f) => f.isUniqueDecodedFrame);
    if (uniqueFrames.length >= 3) {
      const firstT = uniqueFrames[0].timestampSec;
      const lastT = uniqueFrames[uniqueFrames.length - 1].timestampSec;
      if (currentTimeSec >= firstT + 0.0005 && currentTimeSec <= lastT - 0.0005) {
        return;
      }
    }
    const timer = window.setTimeout(() => {
      void extractStripAround(currentTimeSec, swingRef.current);
    }, 180);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, currentTimeSec, swing.id]);

  const seekTo = useCallback((targetSec: number, knownFrameId?: string | null) => {
    const v = videoRef.current;
    const clamped = Math.max(
      swingRef.current.trimWindow.startSec,
      Math.min(swingRef.current.trimWindow.endSec, targetSec),
    );
    const token = ++seekTokenRef.current;
    setCurrentTimeSec(clamped);
    // Cancel active ball-tap mode if player moves away from the marked frame
    if (Math.abs(clamped - swingRef.current.contactMark.timestampSec) > 0.0005) {
      setBallTapMode(false);
    }
    if (knownFrameId !== undefined) {
      setDisplayedFrameId(knownFrameId);
    } else {
      setDisplayedFrameId(null);
    }
    if (v) {
      if (!v.paused) v.pause();
      void waitForVideoSeek(v, clamped).then((landed) => {
        if (seekTokenRef.current !== token) return;
        setCurrentTimeSec(landed);
        if (knownFrameId !== undefined) {
          setDisplayedFrameId(knownFrameId);
        } else {
          const { pixelSig } = computeVideoFrameSignature(v);
          setDisplayedFrameId(
            buildDecodedFrameId(
              swingRef.current.video.sourceFingerprint ?? 'local',
              landed,
              pixelSig,
              stepPrecision === 'approximate_seek',
            ),
          );
        }
      });
    }
  }, [stepPrecision]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (v.currentTime >= swingRef.current.trimWindow.endSec - 0.03) {
        v.currentTime = swingRef.current.trimWindow.startSec;
      }
      v.playbackRate = playbackRate;
      const p = v.play();
      if (p && typeof p.catch === 'function') {
        void p.catch(() => setIsPlaying(false));
      }
    } else {
      v.pause();
    }
  }, [playbackRate]);

  // Real presentation-order frame stepping (uses discovered decoded frames; never hardcoded 1/30s!)
  const handleStepFrame = useCallback(
    (dir: -1 | 1) => {
      const v = videoRef.current;
      const prevTime = v && Number.isFinite(v.currentTime) && v.readyState >= 2 ? v.currentTime : currentTimeSec;
      setBallTapMode(false);

      // 1. Prefer exact neighboring unique decoded frame from our cached presentation sequence
      const uniqueFrames = adjacentFrames.filter((f) => f.isUniqueDecodedFrame);
      if (uniqueFrames.length > 0) {
        let bestIdx = 0;
        let bestDiff = Infinity;
        for (let i = 0; i < uniqueFrames.length; i += 1) {
          const d = Math.abs(uniqueFrames[i].timestampSec - prevTime);
          if (d < bestDiff) {
            bestDiff = d;
            bestIdx = i;
          }
        }
        // Only jump to neighbor in cached sequence if we're close to that index
        if (bestDiff <= Math.max(0.018, estimatedStepSec * 0.9)) {
          const neighborIdx = bestIdx + dir;
          if (neighborIdx >= 0 && neighborIdx < uniqueFrames.length) {
            const neighbor = uniqueFrames[neighborIdx];
            setStepFeedback(null);
            seekTo(neighbor.timestampSec, neighbor.frameId);
            return;
          }
        }
      }

      // 2. Otherwise step by discovered cadence (`estimatedStepSec`), never silently assuming 30fps
      const stepSec = Math.max(0.002, estimatedStepSec);
      const target = Math.max(
        swingRef.current.trimWindow.startSec,
        Math.min(swingRef.current.trimWindow.endSec, prevTime + dir * stepSec),
      );
      const token = ++seekTokenRef.current;
      if (v) {
        if (!v.paused) v.pause();
        void waitForVideoSeek(v, target).then((landed) => {
          if (seekTokenRef.current !== token) return;
          setCurrentTimeSec(landed);
          const { pixelSig } = computeVideoFrameSignature(v);
          setDisplayedFrameId(
            buildDecodedFrameId(
              swingRef.current.video.sourceFingerprint ?? 'local',
              landed,
              pixelSig,
              stepPrecision === 'approximate_seek',
            ),
          );
          if (Math.abs(landed - prevTime) < 0.0005 && Math.abs(target - prevTime) > 0.001) {
            setStepFeedback(
              'This browser stayed on the same decoded image—scrub slightly further or use Between these frames.',
            );
          } else {
            setStepFeedback(null);
          }
        });
      } else {
        setCurrentTimeSec(target);
      }
    },
    [adjacentFrames, currentTimeSec, estimatedStepSec, seekTo, stepPrecision],
  );

  const runPoseCheck = useCallback(
    async (
      forSwing: ForehandSwingAttempt,
      markTimeSec: number,
      markFrameId: string | null,
    ) => {
      poseAbortRef.current?.abort();
      const ctrl = new AbortController();
      poseAbortRef.current = ctrl;
      const runId = ++poseRunIdRef.current;

      if (forSwing.contactMark.kind === 'cannot_see') {
        setIsCheckingPose(false);
        return;
      }

      setIsCheckingPose(true);
      try {
        const snapshot = await detectForehandPoseAtMark({
          videoUrl: forSwing.video.objectUrl,
          sourceKey: forSwing.video.sourceFingerprint ?? 'local',
          markTimeSec,
          markFrameId,
          startSec: forSwing.trimWindow.startSec,
          endSec: forSwing.trimWindow.endSec,
          dominantHand: forSwing.dominantHand,
          signal: ctrl.signal,
        });
        if (poseRunIdRef.current === runId && !ctrl.signal.aborted && swingRef.current.id === forSwing.id) {
          onUpdateSwing({
            ...swingRef.current,
            poseSnapshot: snapshot,
          });
        }
      } catch {
        // Aborted or failed cleanly
      } finally {
        if (poseRunIdRef.current === runId) {
          setIsCheckingPose(false);
        }
      }
    },
    [onUpdateSwing],
  );

  const handleConfirmMark = useCallback(
    async (
      kind: 'single_frame' | 'between_frames' | 'cannot_see',
      overrideFrame?: { timestampSec: number; frameId?: string | null; dataUrl?: string | null },
    ) => {
      const v = videoRef.current;
      const wasPlaying = Boolean(v && !v.paused);
      if (v && wasPlaying) v.pause();

      let landedTime =
        overrideFrame?.timestampSec ??
        (wasPlaying && v && v.readyState >= 2 ? v.currentTime : currentTimeSec);

      if (v && overrideFrame && Math.abs(v.currentTime - overrideFrame.timestampSec) > 0.0005) {
        landedTime = await waitForVideoSeek(v, overrideFrame.timestampSec);
      }

      const capture = v ? computeVideoFrameSignature(v) : { dataUrl: null, pixelSig: 'no_video' };
      const thumb = overrideFrame?.dataUrl ?? capture.dataUrl;

      // Match against cached unique decoded frames for stable frameId
      const uniqueFrames = adjacentFrames.filter((f) => f.isUniqueDecodedFrame);
      const matchedTile = uniqueFrames.find(
        (f) => Math.abs(f.timestampSec - landedTime) <= 0.001,
      );
      const resolvedFrameId =
        overrideFrame?.frameId ??
        matchedTile?.frameId ??
        displayedFrameId ??
        buildDecodedFrameId(
          swingRef.current.video.sourceFingerprint ?? 'local',
          landedTime,
          capture.pixelSig,
          stepPrecision === 'approximate_seek',
        );

      // For "Between these frames", bind to the ACTUAL next distinct decoded frame (never +1/30s!)
      let intervalEndSec: number | null = null;
      let intervalEndFrameId: string | null = null;
      let intervalEndThumb: string | null = null;

      if (kind === 'between_frames') {
        const nextTile = uniqueFrames.find((f) => f.timestampSec > landedTime + 0.0008);
        if (nextTile) {
          intervalEndSec = nextTile.timestampSec;
          intervalEndFrameId = nextTile.frameId;
          intervalEndThumb = nextTile.dataUrl;
        } else {
          const nextStepTarget = Math.min(
            swingRef.current.trimWindow.endSec,
            Number((landedTime + Math.max(0.004, estimatedStepSec)).toFixed(6)),
          );
          intervalEndSec = nextStepTarget;
          if (v && nextStepTarget > landedTime + 0.0005) {
            const nextLanded = await waitForVideoSeek(v, nextStepTarget);
            const nextCap = computeVideoFrameSignature(v);
            intervalEndSec = nextLanded;
            intervalEndThumb = nextCap.dataUrl;
            intervalEndFrameId = buildDecodedFrameId(
              swingRef.current.video.sourceFingerprint ?? 'local',
              nextLanded,
              nextCap.pixelSig,
              stepPrecision === 'approximate_seek',
            );
            // Return cleanly to the first bounding frame
            await waitForVideoSeek(v, landedTime);
          }
        }
      }

      const { mark, ballPointInvalidated } = updateForehandContactMark(
        swingRef.current.contactMark,
        {
          kind,
          timestampSec: Number(landedTime.toFixed(6)),
          frameId: resolvedFrameId,
          intervalEndSec,
          intervalEndFrameId,
          intervalEndThumbnailDataUrl: intervalEndThumb,
          isApproximate: kind === 'between_frames',
          thumbnailDataUrl: thumb ?? swingRef.current.contactMark.thumbnailDataUrl,
        },
      );

      setCurrentTimeSec(mark.timestampSec);
      setDisplayedFrameId(resolvedFrameId);
      setHasConfirmedMark(true);
      setBallInvalidatedNotice(ballPointInvalidated);
      if (kind === 'cannot_see') {
        setBallTapMode(false);
      }

      const updated: ForehandSwingAttempt = {
        ...swingRef.current,
        provisional: false,
        contactMark: mark,
        poseSnapshot:
          kind === 'cannot_see' ? EMPTY_POSE_SNAPSHOT : swingRef.current.poseSnapshot,
      };
      onUpdateSwing(updated);

      await extractStripAround(mark.timestampSec, updated);
      void runPoseCheck(updated, mark.timestampSec, resolvedFrameId);
    },
    [
      adjacentFrames,
      currentTimeSec,
      displayedFrameId,
      estimatedStepSec,
      extractStripAround,
      onUpdateSwing,
      runPoseCheck,
      stepPrecision,
    ],
  );

  const handleMarkSwingWindowAtPlayhead = useCallback(() => {
    const dur = swingRef.current.video.durationSec;
    const center = currentTimeSec;
    const startSec = Math.max(0, Number((center - 1.5).toFixed(2)));
    const endSec = Math.min(dur, Number((center + 1.5).toFixed(2)));
    onUpdateSwing({
      ...swingRef.current,
      trimWindow: { startSec, endSec },
    });
    seekTo(center);
  }, [currentTimeSec, onUpdateSwing, seekTo]);

  // Edge-safe magnified loupe inset AWAY from pointer/fingertip
  const drawLoupeAt = useCallback((normX: number, normY: number) => {
    const v = videoRef.current;
    const loupe = loupeCanvasRef.current;
    if (!v || !loupe || v.readyState < 2 || v.videoWidth === 0) return;
    const ctx = loupe.getContext('2d');
    if (!ctx) return;

    const geom = computeEdgeSafeLoupeGeometry({
      normX,
      normY,
      videoWidth: v.videoWidth,
      videoHeight: v.videoHeight,
      loupeSizePx: loupe.width,
      zoomFactor: 3.4,
    });

    ctx.clearRect(0, 0, loupe.width, loupe.height);
    ctx.save();
    if (swingRef.current.isMirrored) {
      ctx.translate(loupe.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(
      v,
      geom.srcX,
      geom.srcY,
      geom.srcSize,
      geom.srcSize,
      0,
      0,
      loupe.width,
      loupe.height,
    );
    ctx.restore();

    // Crosshair lands on the EXACT selected pixel even near all 4 edges & when mirrored!
    const cx = swingRef.current.isMirrored ? loupe.width - geom.crosshairX : geom.crosshairX;
    const cy = geom.crosshairY;
    ctx.strokeStyle = '#d4ff2a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.moveTo(cx - 14, cy);
    ctx.lineTo(cx - 5, cy);
    ctx.moveTo(cx + 5, cy);
    ctx.lineTo(cx + 14, cy);
    ctx.moveTo(cx, cy - 14);
    ctx.lineTo(cx, cy - 5);
    ctx.moveTo(cx, cy + 5);
    ctx.lineTo(cx, cy + 14);
    ctx.stroke();
  }, []);

  const videoAspect = getUprightVideoAspect(swing.video);

  const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!ballTapMode || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const mapped = mapClientPointToVideoNorm({
      clientX: e.clientX,
      clientY: e.clientY,
      containerRect: rect,
      videoAspect,
      isMirrored: swing.isMirrored,
      zoom: zoomLevel,
    });
    if (!mapped.insideVideo) {
      setLoupeState((prev) => (prev.active ? { ...prev, active: false } : prev));
      return;
    }
    const pointerOnLeft = e.clientX - rect.left < rect.width / 2;
    setLoupeState({
      active: true,
      normX: mapped.normX,
      normY: mapped.normY,
      placeRight: pointerOnLeft,
    });
    drawLoupeAt(mapped.normX, mapped.normY);
  };

  const handleStagePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!ballTapMode || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const mapped = mapClientPointToVideoNorm({
      clientX: e.clientX,
      clientY: e.clientY,
      containerRect: rect,
      videoAspect,
      isMirrored: swing.isMirrored,
      zoom: zoomLevel,
    });
    setLoupeState((prev) => ({ ...prev, active: false }));
    if (!mapped.insideVideo) return;

    // Only accept placement if paused on the marked frame (no silent binding onto a different frame!)
    if (isPlaying || Math.abs(currentTimeSec - swing.contactMark.timestampSec) > Math.max(0.015, estimatedStepSec * 0.7)) {
      setBallTapMode(false);
      return;
    }

    const updatedMark = setForehandBallPoint(swing.contactMark, {
      normX: mapped.normX,
      normY: mapped.normY,
    });
    setBallInvalidatedNotice(false);
    setBallTapMode(false);
    onUpdateSwing({ ...swing, contactMark: updatedMark });
  };

  const handleSwitchDominantHand = (hand: DominantHand) => {
    const { swing: updated, wristCleared } = updateForehandDominantHand(swing, hand);
    onUpdateSwing(updated);
    if (wristCleared && hasConfirmedMark && updated.contactMark.kind !== 'cannot_see') {
      void runPoseCheck(
        updated,
        updated.contactMark.timestampSec,
        updated.contactMark.frameId ?? null,
      );
    }
  };

  const assessment = useMemo(() => evaluateForehandPosition(swing), [swing]);

  // Strict frame-bound guide visibility: hides whenever playing OR away from marked frame!
  const frameMatchToleranceSec = Math.max(0.012, Math.min(0.025, estimatedStepSec * 0.6));
  const isOnMarkedFrame =
    hasConfirmedMark &&
    !isPlaying &&
    (displayedFrameId && swing.contactMark.frameId
      ? displayedFrameId === swing.contactMark.frameId ||
        Math.abs(currentTimeSec - swing.contactMark.timestampSec) <= frameMatchToleranceSec
      : Math.abs(currentTimeSec - swing.contactMark.timestampSec) <= frameMatchToleranceSec);

  const hipGuidePct =
    showGuides &&
    isOnMarkedFrame &&
    assessment.canShowHipGuide &&
    swing.poseSnapshot.hipMidpointNormX !== null
      ? mapVideoNormToContainerPct({
          normX: swing.poseSnapshot.hipMidpointNormX,
          normY: swing.poseSnapshot.hipMidpointNormY ?? 0.55,
          videoAspect,
          containerAspect,
          isMirrored: swing.isMirrored,
        })
      : null;

  const ballDotBound = isBallPointBoundToMark(swing.contactMark.ballPoint, swing.contactMark);
  const ballDotPct =
    showGuides &&
    isOnMarkedFrame &&
    assessment.canShowBallDot &&
    ballDotBound &&
    swing.contactMark.ballPoint !== null
      ? mapVideoNormToContainerPct({
          normX: swing.contactMark.ballPoint.normX,
          normY: swing.contactMark.ballPoint.normY,
          videoAspect,
          containerAspect,
          isMirrored: swing.isMirrored,
        })
      : null;

  const handleSecondFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onCompareAnotherFromFile(file);
  };

  const trimSpan = Math.max(0.05, swing.trimWindow.endSec - swing.trimWindow.startSec);
  const isPortrait = swing.video.orientation === 'portrait';
  const stepFpsLabel =
    estimatedStepSec > 0 ? `${Math.round(1 / estimatedStepSec)} fps` : 'step';

  return (
    <main className="page-container forehand-review-page">
      {/* Compact single-line header */}
      <div className="forehand-compact-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="section-label" style={{ margin: 0 }}>
              {rallyCompareContext
                ? `Rally · ${swing.label} (${rallyCompareContext.step === 'review_first' ? '1 of 2' : '2 of 2'})`
                : `Forehand · ${swing.label}`}
            </span>
            {hasConfirmedMark && (
              <span className="badge badge-lime">
                {swing.contactMark.kind === 'cannot_see'
                  ? 'Contact not visible'
                  : swing.contactMark.isApproximate
                    ? 'Marked by you · Between frames'
                    : 'Marked by you'}
              </span>
            )}
            {swing.isMyReference && <span className="badge badge-ok">My reference</span>}
          </div>
          <h1 id="forehand-main-headline" className="forehand-headline">
            {hasConfirmedMark
              ? assessment.headline
              : rallyCompareContext
                ? `We opened near your mark (${formatRallyTimestamp(rallyCompareContext.bookmarkTimeSec)}). Choose the clearest frame.`
                : 'Pause near contact and mark your frame.'}
          </h1>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {rallyCompareContext ? (
            <button
              id="btn-back-to-rally"
              type="button"
              className="btn btn-sm"
              onClick={rallyCompareContext.onBackToRally}
            >
              <ArrowLeft size={14} />
              <span>Back to rally</span>
            </button>
          ) : (
            <>
              {isMarkingSecondSwing && onCancelSecondSwing && (
                <button
                  id="btn-cancel-forehand-b"
                  type="button"
                  className="btn btn-sm"
                  onClick={onCancelSecondSwing}
                >
                  Cancel
                </button>
              )}
              {hasSecondSwing && !isMarkingSecondSwing && (
                <button
                  id="btn-open-forehand-compare"
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={onOpenCompare}
                >
                  <Columns2 size={14} />
                  <span>Compare swings</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Main two-column layout on desktop; Video directly below headline on mobile */}
      <div className="forehand-workspace-grid">
        <div className="forehand-video-col">
          {/* Large video viewport (portrait-friendly height!) with optional zoom, hip guide, ball dot, and edge-safe loupe */}
          <div
            ref={stageRef}
            id="forehand-video-stage"
            className={`forehand-stage${ballTapMode ? ' ball-tap-active' : ''}${isPortrait ? ' forehand-stage-portrait' : ''}`}
            data-orientation={swing.video.orientation}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerLeave={() => setLoupeState((prev) => ({ ...prev, active: false }))}
          >
            <div
              className="forehand-stage-zoom-layer"
              style={
                zoomLevel !== 1
                  ? { transform: `scale(${zoomLevel})`, transformOrigin: 'center center' }
                  : undefined
              }
            >
              <video
                ref={videoRef}
                id="forehand-video"
                src={swing.video.objectUrl}
                playsInline
                muted
                preload="auto"
                className="forehand-stage-video"
                style={swing.isMirrored ? { transform: 'scaleX(-1)' } : undefined}
                onLoadedMetadata={() => {
                  if (videoRef.current) {
                    videoRef.current.currentTime = currentTimeSec;
                  }
                }}
              />

              {/* Subtle vertical hip-midpoint guide (Pose model) */}
              {hipGuidePct && (
                <div
                  id="forehand-hip-guide"
                  className="forehand-hip-line"
                  style={{ left: `${hipGuidePct.leftPct}%` }}
                  aria-label={
                    assessment.hipGuideIsNearbyEstimate
                      ? 'Vertical hip midpoint guide (nearby frame estimate)'
                      : 'Vertical hip midpoint guide (Pose model)'
                  }
                >
                  <span className="forehand-guide-tag">
                    {assessment.hipGuideIsNearbyEstimate ? 'Hip (nearby frame)' : 'Hip line'}
                  </span>
                </div>
              )}

              {/* Player-marked ball point (strictly bound to this decoded frame!) */}
              {ballDotPct && (
                <div
                  id="forehand-ball-dot"
                  className="forehand-ball-marker"
                  style={{ left: `${ballDotPct.leftPct}%`, top: `${ballDotPct.topPct}%` }}
                  aria-label="Ball point marked by you"
                />
              )}
            </div>

            {/* Edge-safe magnified loupe positioned AWAY from fingertip/cursor */}
            <canvas
              ref={loupeCanvasRef}
              id="forehand-ball-loupe"
              width={116}
              height={116}
              className={`forehand-loupe ${loupeState.placeRight ? 'loupe-right' : 'loupe-left'}`}
              style={{ display: loupeState.active && ballTapMode ? 'block' : 'none' }}
            />

            {ballTapMode && (
              <div className="forehand-tap-banner">
                Tap the ball on this frame (magnifier stays clear of your finger)
              </div>
            )}

            {/* Clean minimal bottom-left time readout when paused */}
            {!isPlaying && (
              <div className="forehand-hud-chip mono">
                {currentTimeSec.toFixed(3)}s · {playbackRate}×
                {zoomLevel > 1 ? ` · ${zoomLevel}× zoom` : ''}
              </div>
            )}
          </div>

          {/* Inline quick direction prompt directly under video if not yet confirmed */}
          {!swing.directionConfirmed && (
            <div id="forehand-inline-direction" className="forehand-inline-direction">
              <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)' }}>
                Which way are you hitting?
              </span>
              <div className="consistency-phase-pills" role="group" aria-label="Hitting direction">
                {(
                  [
                    { id: 'left_to_right', label: 'Left → Right' },
                    { id: 'right_to_left', label: 'Right → Left' },
                  ] as Array<{ id: HittingDirection; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    id={`btn-dir-${opt.id}`}
                    type="button"
                    className="speed-pill"
                    data-active={false}
                    onClick={() =>
                      onUpdateSwing(
                        updateForehandOrientation(swing, {
                          hittingDirection: opt.id,
                          directionConfirmed: true,
                        }),
                      )
                    }
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Scrubber & Playback Bar */}
          <div className="forehand-controls-bar panel">
            <input
              id="forehand-scrubber"
              type="range"
              aria-label="Scrub forehand video"
              min={swing.trimWindow.startSec}
              max={swing.trimWindow.endSec}
              step={Math.min(0.01, Math.max(0.002, Number((estimatedStepSec / 2).toFixed(4))))}
              value={Math.max(
                swing.trimWindow.startSec,
                Math.min(swing.trimWindow.endSec, currentTimeSec),
              )}
              onChange={(e) => seekTo(Number(e.target.value))}
              className="forehand-scrubber"
            />

            <div className="forehand-playback-row">
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  id="btn-forehand-play"
                  type="button"
                  className="btn btn-sm"
                  onClick={togglePlay}
                >
                  {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                  <span>{isPlaying ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  id="btn-forehand-prev-frame"
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handleStepFrame(-1)}
                  aria-label={
                    stepPrecision === 'exact_decoded'
                      ? 'Previous decoded frame'
                      : 'Previous approximate step'
                  }
                >
                  <ChevronLeft size={14} />
                  <span>Prev</span>
                </button>
                <button
                  id="btn-forehand-next-frame"
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handleStepFrame(1)}
                  aria-label={
                    stepPrecision === 'exact_decoded'
                      ? 'Next decoded frame'
                      : 'Next approximate step'
                  }
                >
                  <span>Next</span>
                  <ChevronRight size={14} />
                </button>
                <span
                  id="forehand-step-precision"
                  className="mono"
                  style={{ fontSize: 11, color: 'var(--text-muted)' }}
                >
                  {stepPrecision === 'exact_decoded'
                    ? `1 frame (~${stepFpsLabel})`
                    : `~${Math.round(estimatedStepSec * 1000)}ms approx`}
                </span>
              </div>

              <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                {SPEED_OPTIONS.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    className="speed-pill"
                    data-active={playbackRate === rate}
                    onClick={() => setPlaybackRate(rate)}
                  >
                    {rate}×
                  </button>
                ))}
                {!isPlaying && (
                  <button
                    id="btn-forehand-zoom"
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      const nextIdx = (ZOOM_OPTIONS.indexOf(zoomLevel) + 1) % ZOOM_OPTIONS.length;
                      setZoomLevel(ZOOM_OPTIONS[nextIdx]);
                    }}
                    title="Zoom paused frame"
                  >
                    <ZoomIn size={13} />
                    <span>{zoomLevel === 1 ? 'Zoom' : `${zoomLevel}×`}</span>
                  </button>
                )}
                {zoomLevel > 1 && (
                  <button
                    id="btn-forehand-zoom-reset"
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => setZoomLevel(1)}
                  >
                    Reset view
                  </button>
                )}
                <button
                  id="btn-forehand-toggle-guides"
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setShowGuides((v) => !v)}
                >
                  {showGuides ? <EyeOff size={13} /> : <Eye size={13} />}
                  <span>{showGuides ? 'Hide guides' : 'Show guides'}</span>
                </button>
              </div>
            </div>

            {stepFeedback && (
              <p className="finding-sub" style={{ margin: '4px 0 0', fontSize: 12 }}>
                {stepFeedback}
              </p>
            )}
          </div>

          {/* Optional multi-swing practice strip directly below player */}
          {attemptStripNode}

          {/* Primary Contact-Marking Bar */}
          <section className="panel forehand-mark-bar" aria-label="Mark near contact">
            <div className="finding-card-top" style={{ flexWrap: 'wrap', gap: 8 }}>
              <span style={{ fontSize: 13.5, color: 'var(--text-primary)', fontWeight: 500 }}>
                {hasConfirmedMark
                  ? 'Refine your contact mark or tap the ball.'
                  : 'Pause where the ball looks closest to the strings.'}
              </span>
              {hasConfirmedMark && (
                <button
                  id="btn-forehand-jump-mark"
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() =>
                    seekTo(swing.contactMark.timestampSec, swing.contactMark.frameId ?? null)
                  }
                >
                  <RotateCcw size={13} />
                  <span>My mark ({swing.contactMark.timestampSec.toFixed(2)}s)</span>
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                id="btn-mark-near-contact"
                type="button"
                className={hasConfirmedMark ? 'btn btn-sm btn-secondary-lime' : 'btn btn-primary'}
                onClick={() => void handleConfirmMark('single_frame')}
              >
                <Target size={15} />
                <span>
                  {hasConfirmedMark
                    ? `Update mark (${currentTimeSec.toFixed(2)}s)`
                    : `Mark near contact (${currentTimeSec.toFixed(2)}s)`}
                </span>
              </button>

              <button
                id="btn-mark-between-frames"
                type="button"
                className="btn btn-sm"
                onClick={() => void handleConfirmMark('between_frames')}
              >
                Between these frames
              </button>

              <button
                id="btn-mark-cannot-see"
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => void handleConfirmMark('cannot_see')}
              >
                Can’t see contact
              </button>
            </div>

            {/* Between-frames dual bounding thumbnails so uncertainty is visually honest */}
            {hasConfirmedMark &&
              swing.contactMark.kind === 'between_frames' &&
              swing.contactMark.thumbnailDataUrl && (
                <div id="forehand-between-pair" className="forehand-between-pair">
                  <span className="section-label" style={{ margin: 0 }}>
                    Bounding frames around contact ({swing.contactMark.timestampSec.toFixed(3)}s –{' '}
                    {(swing.contactMark.intervalEndSec ?? swing.contactMark.timestampSec).toFixed(3)}s)
                  </span>
                  <div className="forehand-between-grid">
                    <div className="forehand-between-card">
                      <img
                        src={swing.contactMark.thumbnailDataUrl}
                        alt="Frame before contact"
                        className="forehand-strip-img"
                        style={swing.isMirrored ? { transform: 'scaleX(-1)' } : undefined}
                      />
                      <span className="mono forehand-strip-time">
                        Frame 1 · {swing.contactMark.timestampSec.toFixed(3)}s
                      </span>
                    </div>
                    {swing.contactMark.intervalEndThumbnailDataUrl && (
                      <div className="forehand-between-card">
                        <img
                          src={swing.contactMark.intervalEndThumbnailDataUrl}
                          alt="Frame after contact"
                          className="forehand-strip-img"
                          style={swing.isMirrored ? { transform: 'scaleX(-1)' } : undefined}
                        />
                        <span className="mono forehand-strip-time">
                          Frame 2 ·{' '}
                          {(swing.contactMark.intervalEndSec ?? swing.contactMark.timestampSec).toFixed(3)}s
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

            {/* Optional Ball Tap Control once a contact frame is confirmed */}
            {hasConfirmedMark && swing.contactMark.kind !== 'cannot_see' && (
              <div className="forehand-ball-row">
                <button
                  id="btn-tap-ball-toggle"
                  type="button"
                  className={`btn btn-sm ${ballTapMode ? 'btn-primary' : 'btn-secondary-lime'}`}
                  onClick={() => {
                    seekTo(swing.contactMark.timestampSec, swing.contactMark.frameId ?? null);
                    setBallTapMode((v) => !v);
                  }}
                >
                  <Crosshair size={14} />
                  <span>
                    {ballTapMode
                      ? 'Tap the ball on the video above…'
                      : swing.contactMark.ballPoint
                        ? 'Reposition ball point'
                        : 'Tap ball on this frame (optional)'}
                  </span>
                </button>
                {swing.contactMark.ballPoint && (
                  <button
                    id="btn-clear-ball-point"
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() =>
                      onUpdateSwing({
                        ...swing,
                        contactMark: setForehandBallPoint(swing.contactMark, null),
                      })
                    }
                  >
                    <Undo2 size={13} />
                    <span>Clear ball point</span>
                  </button>
                )}
              </div>
            )}

            {ballInvalidatedNotice && (
              <div className="alert-box alert-box-info" style={{ padding: '8px 10px', fontSize: 12 }}>
                <AlertCircle size={14} style={{ flexShrink: 0 }} />
                <span>
                  Frame changed—your previous ball point was cleared so an old dot never carries
                  onto a different image. Tap the ball again if it’s clear here.
                </span>
              </div>
            )}

            {/* Single horizontal scrollable strip of real adjacent decoded frames */}
            {(isExtractingStrip || adjacentFrames.length > 0) && (
              <div id="forehand-adjacent-strip" className="forehand-adjacent-strip">
                <span className="section-label" style={{ margin: 0 }}>
                  {isExtractingStrip
                    ? 'Reading nearby frames…'
                    : 'Nearby decoded frames (swipe & tap to refine)'}
                </span>
                <div className="forehand-strip-row">
                  {adjacentFrames.map((frame, i) => {
                    const isSelected =
                      swing.contactMark.frameId
                        ? frame.frameId === swing.contactMark.frameId
                        : Math.abs(frame.timestampSec - swing.contactMark.timestampSec) <= 0.002;
                    return (
                      <button
                        key={`${frame.frameId || frame.timestampSec}-${i}`}
                        type="button"
                        className="forehand-strip-tile"
                        data-active={isSelected}
                        onClick={() => {
                          seekTo(frame.timestampSec, frame.frameId);
                          void handleConfirmMark('single_frame', {
                            timestampSec: frame.timestampSec,
                            frameId: frame.frameId,
                            dataUrl: frame.dataUrl,
                          });
                        }}
                      >
                        <img
                          src={frame.dataUrl}
                          alt={`Frame at ${frame.timestampSec.toFixed(3)}s`}
                          className="forehand-strip-img"
                          style={swing.isMirrored ? { transform: 'scaleX(-1)' } : undefined}
                        />
                        <span className="mono forehand-strip-time">
                          {frame.timestampSec.toFixed(2)}s
                          {!frame.isUniqueDecodedFrame ? ' · same' : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Optional Swing Window Trim for longer recordings */}
          {swing.video.durationSec >= 4.5 && (
            <section className="collapsible-panel">
              <button
                id="btn-toggle-forehand-window"
                type="button"
                className="collapsible-trigger"
                aria-expanded={swingWindowOpen}
                onClick={() => setSwingWindowOpen((v) => !v)}
              >
                <span className="collapsible-trigger-left">
                  <Scissors size={14} />
                  <span>
                    Swing window ({swing.trimWindow.startSec.toFixed(1)}s–
                    {swing.trimWindow.endSec.toFixed(1)}s · {trimSpan.toFixed(1)}s)
                  </span>
                </span>
                {swingWindowOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
              {swingWindowOpen && (
                <div className="collapsible-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <button
                      id="btn-mark-this-swing-window"
                      type="button"
                      className="btn btn-sm btn-secondary-lime"
                      onClick={handleMarkSwingWindowAtPlayhead}
                    >
                      Center window around {currentTimeSec.toFixed(1)}s
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() =>
                        onUpdateSwing({
                          ...swing,
                          trimWindow: { startSec: 0, endSec: swing.video.durationSec },
                        })
                      }
                    >
                      Use full video
                    </button>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      Start ({swing.trimWindow.startSec.toFixed(2)}s)
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0.2, swing.trimWindow.endSec - 0.3)}
                        step={0.05}
                        value={swing.trimWindow.startSec}
                        onChange={(e) =>
                          onUpdateSwing({
                            ...swing,
                            trimWindow: {
                              ...swing.trimWindow,
                              startSec: Number(e.target.value),
                            },
                          })
                        }
                        style={{ width: '100%' }}
                      />
                    </label>
                    <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      End ({swing.trimWindow.endSec.toFixed(2)}s)
                      <input
                        type="range"
                        min={Math.min(swing.video.durationSec, swing.trimWindow.startSec + 0.3)}
                        max={swing.video.durationSec}
                        step={0.05}
                        value={swing.trimWindow.endSec}
                        onChange={(e) =>
                          onUpdateSwing({
                            ...swing,
                            trimWindow: {
                              ...swing.trimWindow,
                              endSec: Number(e.target.value),
                            },
                          })
                        }
                        style={{ width: '100%' }}
                      />
                    </label>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>

        {/* Right Insight & Setup Column */}
        <aside className="forehand-side-col" aria-label="Forehand review details">
          {/* Finding + Primary Comparison CTA */}
          <section id="forehand-finding-card" className="finding-card">
            <p className="finding-sub" style={{ margin: 0 }}>
              {hasConfirmedMark
                ? assessment.observation
                : 'Step to the frame where the ball looks closest to your strings, then tap Mark near contact.'}
            </p>

            {hasConfirmedMark && assessment.handPathObservation && (
              <p id="forehand-hand-path" className="finding-sub" style={{ margin: 0, fontSize: 13 }}>
                {assessment.handPathObservation}
              </p>
            )}

            {isCheckingPose && (
              <p className="finding-sub" style={{ margin: 0, fontSize: 12, color: 'var(--accent-lime)' }}>
                Checking vertical hip guide on your device…
              </p>
            )}

            <div className="forehand-next-box">
              <span className="section-label" style={{ margin: 0 }}>
                Next practice check
              </span>
              <p className="finding-sub" style={{ margin: 0 }}>
                {assessment.nextPracticeQuestion}
              </p>
            </div>

            {/* Single clear Reference & Optional Result row */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                id="btn-forehand-my-reference"
                type="button"
                className={`btn btn-sm ${swing.isMyReference ? 'btn-secondary-lime' : ''}`}
                onClick={() => onUpdateSwing({ ...swing, isMyReference: !swing.isMyReference })}
              >
                <Star size={13} />
                <span>{swing.isMyReference ? 'My reference ✓' : 'Use as reference'}</span>
              </button>
              <button
                id="btn-forehand-add-result"
                type="button"
                className="btn btn-sm btn-ghost"
                aria-expanded={resultOpen}
                onClick={() => setResultOpen((v) => !v)}
              >
                <span>
                  {swing.resultTag
                    ? `Result: ${swing.resultTag.replace('_', ' ')}`
                    : 'Add result'}
                </span>
              </button>
            </div>

            {resultOpen && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {RESULT_TAG_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="speed-pill"
                    data-active={swing.resultTag === opt.id}
                    onClick={() =>
                      onUpdateSwing({
                        ...swing,
                        resultTag: swing.resultTag === opt.id ? null : opt.id,
                      })
                    }
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {/* Primary Compare / Next Swing CTA (ONE primary lime button per step!) */}
            {rallyCompareContext ? (
              <button
                id={
                  rallyCompareContext.step === 'review_first'
                    ? 'btn-rally-compare-next'
                    : 'btn-rally-compare-open'
                }
                type="button"
                className="btn btn-primary"
                style={{ width: '100%' }}
                disabled={!hasConfirmedMark}
                onClick={rallyCompareContext.onPrimaryContinue}
              >
                <Columns2 size={15} />
                <span>
                  {!hasConfirmedMark
                    ? 'Mark near contact to continue'
                    : rallyCompareContext.step === 'review_first'
                      ? rallyCompareContext.otherForehandConfirmed
                        ? 'Compare both forehands'
                        : `Review second forehand (${rallyCompareContext.otherForehandLabel})`
                      : 'Compare both forehands'}
                </span>
              </button>
            ) : !isMarkingSecondSwing ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {hasSecondSwing && (
                  <button
                    id="btn-side-see-a-vs-b"
                    type="button"
                    className="btn btn-primary"
                    style={{ width: '100%' }}
                    onClick={onOpenCompare}
                  >
                    <Columns2 size={15} />
                    <span>Compare with reference</span>
                  </button>
                )}
                {swing.video.durationSec >= 4.0 && (
                  <button
                    id="btn-compare-same-video-forehand"
                    type="button"
                    className={
                      hasConfirmedMark && !hasSecondSwing ? 'btn btn-primary' : 'btn btn-sm'
                    }
                    style={{ width: '100%' }}
                    onClick={onCompareAnotherFromSameVideo}
                  >
                    <Scissors size={14} />
                    <span>Mark another swing in this video</span>
                  </button>
                )}
                <button
                  id="btn-compare-another-forehand"
                  type="button"
                  className={
                    hasConfirmedMark && !hasSecondSwing && swing.video.durationSec < 4.0
                      ? 'btn btn-primary'
                      : 'btn btn-sm'
                  }
                  style={{ width: '100%' }}
                  onClick={() => secondFileInputRef.current?.click()}
                >
                  <Upload size={15} />
                  <span>
                    {hasSecondSwing
                      ? 'Add another swing from a file'
                      : 'Compare with another video'}
                  </span>
                </button>
                <input
                  ref={secondFileInputRef}
                  id="input-forehand-b-file"
                  type="file"
                  accept="video/*,.mp4,.mov,.webm,.m4v"
                  style={{ display: 'none' }}
                  onChange={handleSecondFileChange}
                />
              </div>
            ) : (
              <button
                id="btn-finish-swing-b-compare"
                type="button"
                className="btn btn-primary"
                style={{ width: '100%' }}
                disabled={!hasConfirmedMark}
                onClick={onOpenCompare}
              >
                <Columns2 size={15} />
                <span>
                  {hasConfirmedMark
                    ? 'Compare with reference'
                    : 'Mark near contact to compare'}
                </span>
              </button>
            )}
          </section>

          {/* Compact collapsible Swing Settings (keeps screen calm & focused on video!) */}
          <section className="collapsible-panel">
            <button
              id="btn-forehand-settings-toggle"
              type="button"
              className="collapsible-trigger"
              aria-expanded={settingsOpen}
              onClick={() => setSettingsOpen((v) => !v)}
            >
              <span className="collapsible-trigger-left">
                <SlidersHorizontal size={14} />
                <span>
                  Swing settings · {swing.dominantHand === 'right' ? 'RH' : 'LH'} ·{' '}
                  {swing.directionConfirmed
                    ? swing.hittingDirection === 'left_to_right'
                      ? 'L→R'
                      : 'R→L'
                    : 'Direction needed'}
                </span>
              </span>
              {settingsOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            {settingsOpen && (
              <div className="collapsible-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="forehand-setting-row">
                  <span className="forehand-setting-label">Hitting direction on screen</span>
                  <div className="consistency-phase-pills" role="group" aria-label="Hitting direction settings">
                    {(
                      [
                        { id: 'left_to_right', label: 'Left → Right' },
                        { id: 'right_to_left', label: 'Right → Left' },
                      ] as Array<{ id: HittingDirection; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        id={swing.directionConfirmed ? `btn-dir-${opt.id}` : undefined}
                        type="button"
                        className="speed-pill"
                        data-active={swing.hittingDirection === opt.id && swing.directionConfirmed}
                        onClick={() =>
                          onUpdateSwing(
                            updateForehandOrientation(swing, {
                              hittingDirection: opt.id,
                              directionConfirmed: true,
                            }),
                          )
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="forehand-setting-row">
                  <span className="forehand-setting-label">Hitting hand &amp; mirroring</span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {(['right', 'left'] as DominantHand[]).map((hand) => (
                      <button
                        key={hand}
                        id={`btn-fh-hand-${hand}`}
                        type="button"
                        className="speed-pill"
                        data-active={swing.dominantHand === hand}
                        onClick={() => handleSwitchDominantHand(hand)}
                      >
                        {hand === 'right' ? 'Right-handed' : 'Left-handed'}
                      </button>
                    ))}
                    <button
                      id="btn-forehand-mirror"
                      type="button"
                      className="speed-pill"
                      data-active={swing.isMirrored}
                      onClick={() =>
                        onUpdateSwing(
                          updateForehandOrientation(swing, { isMirrored: !swing.isMirrored }),
                        )
                      }
                    >
                      <FlipHorizontal2 size={12} style={{ marginRight: 4, verticalAlign: '-1px' }} />
                      Mirrored
                    </button>
                  </div>
                </div>

                <div className="forehand-setting-row">
                  <span className="forehand-setting-label">Original recording speed</span>
                  <div className="consistency-phase-pills">
                    {(
                      [
                        { id: 'unknown', label: 'Not sure' },
                        { id: 'normal', label: 'Normal' },
                        { id: 'slow_motion', label: 'Slow-mo' },
                      ] as Array<{ id: RecordingSpeedScale; label: string }>
                    ).map((sp) => (
                      <button
                        key={sp.id}
                        type="button"
                        className="speed-pill"
                        data-active={swing.recordingSpeed === sp.id}
                        onClick={() => onUpdateSwing({ ...swing, recordingSpeed: sp.id })}
                      >
                        {sp.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* On-demand "Why this result?" provenance disclosure */}
          <section className="collapsible-panel">
            <button
              id="btn-forehand-why"
              type="button"
              className="collapsible-trigger"
              aria-expanded={whyOpen}
              onClick={() => setWhyOpen((v) => !v)}
            >
              <span className="collapsible-trigger-left">
                <HelpCircle size={14} />
                <span>Why this result?</span>
              </span>
              {whyOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            {whyOpen && (
              <div className="collapsible-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <ul className="limitation-list" style={{ margin: 0 }}>
                  {assessment.provenanceItems.map((item, i) => (
                    <li key={i}>
                      <strong>{item.source}:</strong> {item.label}
                    </li>
                  ))}
                  {assessment.whyDetails.map((line, i) => (
                    <li key={`w-${i}`}>{line}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <div style={{ display: 'flex', gap: 8 }}>
            {rallyCompareContext ? (
              <button
                id="btn-back-to-rally-footer"
                type="button"
                className="btn btn-sm"
                style={{ flex: 1 }}
                onClick={rallyCompareContext.onBackToRally}
              >
                <ArrowLeft size={13} />
                <span>Back to rally</span>
              </button>
            ) : (
              <button
                id="btn-forehand-new-video"
                type="button"
                className="btn btn-sm"
                style={{ flex: 1 }}
                onClick={onNewVideo}
              >
                <Film size={13} />
                <span>New video</span>
              </button>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}
