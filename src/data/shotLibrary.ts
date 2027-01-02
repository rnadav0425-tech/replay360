import type { TennisShotDefinition, TennisShotGroup } from '../types/rally';

/**
 * Single canonical tennis shot library shared by the homepage "All shots" panel
 * and the Rally "More…" picker so labels never conflict across screens.
 */
export const TENNIS_SHOT_GROUPS: TennisShotGroup[] = [
  {
    id: 'serves',
    title: 'Serves',
    shots: [
      {
        id: 'serve',
        label: 'Serve',
        shortLabel: 'Serve',
        category: 'serves',
        isQuickChoice: true,
        guidedMode: 'serve',
      },
      {
        id: 'flat_serve',
        label: 'Flat serve',
        shortLabel: 'Flat serve',
        category: 'serves',
        isVariation: true,
      },
      {
        id: 'slice_serve',
        label: 'Slice serve',
        shortLabel: 'Slice serve',
        category: 'serves',
        isVariation: true,
      },
      {
        id: 'kick_serve',
        label: 'Kick serve',
        shortLabel: 'Kick serve',
        category: 'serves',
        isVariation: true,
      },
      {
        id: 'underarm_serve',
        label: 'Underarm serve',
        shortLabel: 'Underarm',
        category: 'serves',
        isVariation: true,
      },
    ],
  },
  {
    id: 'groundstrokes',
    title: 'Groundstrokes',
    shots: [
      {
        id: 'forehand',
        label: 'Forehand',
        shortLabel: 'Forehand',
        category: 'groundstrokes',
        isQuickChoice: true,
        guidedMode: 'forehand',
      },
      {
        id: 'backhand',
        label: 'Backhand',
        shortLabel: 'Backhand',
        category: 'groundstrokes',
        isQuickChoice: true,
      },
      {
        id: 'one_handed_backhand',
        label: 'One-handed backhand',
        shortLabel: '1H Backhand',
        category: 'groundstrokes',
        isVariation: true,
      },
      {
        id: 'two_handed_backhand',
        label: 'Two-handed backhand',
        shortLabel: '2H Backhand',
        category: 'groundstrokes',
        isVariation: true,
      },
      {
        id: 'slice',
        label: 'Backhand slice',
        shortLabel: 'Slice',
        category: 'groundstrokes',
        isVariation: true,
      },
    ],
  },
  {
    id: 'returns',
    title: 'Returns',
    shots: [
      {
        id: 'forehand_return',
        label: 'Forehand return',
        shortLabel: 'FH Return',
        category: 'returns',
      },
      {
        id: 'backhand_return',
        label: 'Backhand return',
        shortLabel: 'BH Return',
        category: 'returns',
      },
    ],
  },
  {
    id: 'net_play',
    title: 'Net play',
    shots: [
      {
        id: 'volley',
        label: 'Volley',
        shortLabel: 'Volley',
        category: 'net_play',
        isQuickChoice: true,
      },
      {
        id: 'overhead',
        label: 'Overhead smash',
        shortLabel: 'Overhead',
        category: 'net_play',
        isQuickChoice: true,
      },
      {
        id: 'forehand_volley',
        label: 'Forehand volley',
        shortLabel: 'FH Volley',
        category: 'net_play',
        isVariation: true,
      },
      {
        id: 'backhand_volley',
        label: 'Backhand volley',
        shortLabel: 'BH Volley',
        category: 'net_play',
        isVariation: true,
      },
      {
        id: 'half_volley',
        label: 'Half-volley',
        shortLabel: 'Half-volley',
        category: 'net_play',
        isVariation: true,
      },
      {
        id: 'swinging_volley',
        label: 'Swinging volley',
        shortLabel: 'Swing volley',
        category: 'net_play',
        isVariation: true,
      },
    ],
  },
  {
    id: 'specialty',
    title: 'Specialty shots',
    shots: [
      {
        id: 'approach_shot',
        label: 'Approach shot',
        shortLabel: 'Approach',
        category: 'specialty',
      },
      {
        id: 'drop_shot',
        label: 'Drop shot',
        shortLabel: 'Drop shot',
        category: 'specialty',
      },
      {
        id: 'lob',
        label: 'Lob',
        shortLabel: 'Lob',
        category: 'specialty',
      },
      {
        id: 'passing_shot',
        label: 'Passing shot',
        shortLabel: 'Passing shot',
        category: 'specialty',
        isVariation: true,
      },
      {
        id: 'tweener',
        label: 'Tweener',
        shortLabel: 'Tweener',
        category: 'specialty',
        isVariation: true,
      },
    ],
  },
  {
    id: 'other',
    title: 'Other',
    shots: [
      {
        id: 'other',
        label: 'Other',
        shortLabel: 'Other',
        category: 'other',
      },
      {
        id: 'not_sure',
        label: 'Not sure',
        shortLabel: 'Not sure',
        category: 'other',
      },
    ],
  },
];

export const ALL_TENNIS_SHOTS: TennisShotDefinition[] = TENNIS_SHOT_GROUPS.flatMap((g) => g.shots);

const SHOT_BY_ID = new Map<string, TennisShotDefinition>(
  ALL_TENNIS_SHOTS.map((shot) => [shot.id, shot]),
);

/** Fast one-tap choices shown right after tapping "Mark shot" inside a rally */
export const RALLY_QUICK_SHOT_IDS = ['serve', 'forehand', 'backhand', 'volley', 'overhead'] as const;

export const RALLY_QUICK_SHOTS: TennisShotDefinition[] = RALLY_QUICK_SHOT_IDS.map(
  (id) => SHOT_BY_ID.get(id)!,
);

export function getShotDefinitionById(shotId: string): TennisShotDefinition {
  return (
    SHOT_BY_ID.get(shotId) ?? {
      id: 'other',
      label: 'Other',
      shortLabel: 'Other',
      category: 'other',
    }
  );
}

/** Formats seconds into a clean, readable rally clock label like 0:02, 0:14, or 1:05 */
export function formatRallyTimestamp(sec: number, showTenths = false): string {
  const safe = Number.isFinite(sec) ? Math.max(0, sec) : 0;
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  if (showTenths) {
    const whole = Math.floor(rem);
    const tenths = Math.floor((rem - whole) * 10);
    return `${mins}:${String(whole).padStart(2, '0')}.${tenths}`;
  }
  const rounded = Math.round(rem);
  if (rounded === 60) {
    return `${mins + 1}:00`;
  }
  return `${mins}:${String(rounded).padStart(2, '0')}`;
}
