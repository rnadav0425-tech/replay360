import type { VideoMetadata } from './analysis';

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
}

export interface RallySession {
  id: string;
  video: VideoMetadata;
  marks: RallyShotMark[];
  /** Optional shot pre-selected when entering Rally from the homepage "All shots" library */
  preferredShotId?: string | null;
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
