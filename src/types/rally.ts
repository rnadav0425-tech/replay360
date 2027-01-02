import type { DominantHand, VideoMetadata } from './analysis';
import type { ForehandSwingAttempt } from './forehand';

export type RallyShotCategory =
  | 'serves'
  | 'groundstrokes'
  | 'returns'
  | 'net_play'
  | 'specialty'
  | 'other';

export interface TennisShotDefinition {
  id: string;
  label: string;
  shortLabel: string;
  category: RallyShotCategory;
  /** Shown in the fast one-tap bar inside Rally without opening More */
  isQuickChoice?: boolean;
  /** Hidden inside a group's expandable variations until the player opens the group */
  isVariation?: boolean;
  /** Present only for shots that currently have a dedicated guided review screen */
  guidedMode?: 'serve' | 'forehand';
}

export interface TennisShotGroup {
  id: RallyShotCategory;
  title: string;
  shots: TennisShotDefinition[];
}

export interface RallyShotMark {
  id: string;
  /** The moment chosen by the player (not claimed as automatic ball contact) */
  timestampSec: number;
  shotId: string;
  shotLabel: string;
  category: RallyShotCategory;
  createdAtMs: number;
  /** Optional small still captured from the player's own video when marking (null if unavailable — never fabricated) */
  thumbnailDataUrl?: string | null;
}

export interface RallySession {
  id: string;
  video: VideoMetadata;
  marks: RallyShotMark[];
  /** Optional shot pre-selected when entering Rally from the homepage "All shots" library */
  preferredShotId?: string | null;
  /** Last shot label chosen by the user inside this rally (convenience pill for repetitive drills) */
  lastShotId?: string | null;
  /** Preserved UI filter when returning from temporary Forehand comparison */
  activeFilterId?: string;
  /** Preserved approximate video time when returning from temporary Forehand comparison */
  savedTimeSec?: number;
  /** Preserved player-selected forehand mark IDs (up to 2) when 3+ standard forehands exist */
  selectedForehandIds?: string[];
}

export interface RallyFilterOption {
  id: string; // 'all' or shotId
  label: string;
  count: number;
}

export interface RallyReplayWindow {
  startSec: number;
  endSec: number;
}

export type RallyCompareStep = 'review_first' | 'review_second' | 'compare';

/**
 * Isolated temporary 2-forehand guided review launched from a Rally session.
 * Kept strictly separate from standalone Forehand practice sets and Serve sessions.
 * Does NOT own or revoke the Rally recording's objectUrl.
 */
export interface RallyForehandCompareSession {
  id: string;
  rallySessionId: string;
  sourceObjectUrl: string;
  step: RallyCompareStep;
  markAId: string;
  markBId: string;
  markATimeSec: number;
  markBTimeSec: number;
  swing1: ForehandSwingAttempt;
  swing2: ForehandSwingAttempt;
  swing1Confirmed: boolean;
  swing2Confirmed: boolean;
  dominantHandDefault: DominantHand;
}
