import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import { TENNIS_SHOT_GROUPS } from '../data/shotLibrary';
import type { RallyShotCategory, TennisShotDefinition } from '../types/rally';

interface AllShotsPanelProps {
  /** 'homepage' opens as a clean compact sheet; 'rally' renders inline below the video so it never covers the player */
  mode: 'homepage' | 'rally';
  selectedShotId?: string | null;
  title?: string;
  onSelectShot: (shot: TennisShotDefinition) => void;
  onClose: () => void;
}

export function AllShotsPanel({
  mode,
  selectedShotId = null,
  title,
  onSelectShot,
  onClose,
}: AllShotsPanelProps) {
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const toggleGroup = (groupId: RallyShotCategory) => {
    setExpandedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  return (
    <section
      id={mode === 'homepage' ? 'all-shots-homepage-panel' : 'all-shots-rally-panel'}
      className={`panel all-shots-panel all-shots-panel-${mode}`}
      aria-label={title ?? 'All tennis shots'}
    >
      <div className="all-shots-header">
        <div>
          <h2 className="all-shots-title">{title ?? 'All tennis shots'}</h2>
          <p className="all-shots-subtitle">
            Serve and forehand have guided review. You can mark and replay the other shots.
          </p>
        </div>
        <button
          id="btn-close-all-shots"
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={onClose}
          aria-label="Close all shots list"
        >
          <X size={15} />
          <span>Close</span>
        </button>
      </div>

      <div className="all-shots-groups">
        {TENNIS_SHOT_GROUPS.map((group) => {
          const commonShots = group.shots.filter((s) => !s.isVariation);
          const variationShots = group.shots.filter((s) => s.isVariation);
          const isExpanded = Boolean(expandedGroups[group.id]);

          return (
            <div key={group.id} className="all-shots-group">
              <div className="all-shots-group-head">
                <span className="section-label" style={{ margin: 0 }}>
                  {group.title}
                </span>
                {variationShots.length > 0 && (
                  <button
                    id={`btn-expand-group-${group.id}`}
                    type="button"
                    className="all-shots-expand-btn"
                    aria-expanded={isExpanded}
                    onClick={() => toggleGroup(group.id)}
                  >
                    {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    <span>
                      {isExpanded
                        ? 'Hide variations'
                        : `${variationShots.length} more`}
                    </span>
                  </button>
                )}
              </div>

              <div className="all-shots-row-list">
                {commonShots.map((shot) => (
                  <button
                    key={shot.id}
                    id={`btn-shot-lib-${shot.id}`}
                    type="button"
                    className="all-shots-row-btn"
                    data-selected={selectedShotId === shot.id}
                    onClick={() => onSelectShot(shot)}
                  >
                    <span className="all-shots-row-label">{shot.label}</span>
                    {mode === 'homepage' && shot.guidedMode ? (
                      <span className="badge badge-lime">Guided review</span>
                    ) : (
                      <span className="all-shots-row-meta">
                        {mode === 'homepage' ? 'Mark & replay' : 'Use label'}
                      </span>
                    )}
                  </button>
                ))}

                {isExpanded &&
                  variationShots.map((shot) => (
                    <button
                      key={shot.id}
                      id={`btn-shot-lib-${shot.id}`}
                      type="button"
                      className="all-shots-row-btn all-shots-row-variation"
                      data-selected={selectedShotId === shot.id}
                      onClick={() => onSelectShot(shot)}
                    >
                      <span className="all-shots-row-label">{shot.label}</span>
                      <span className="all-shots-row-meta">
                        {mode === 'homepage' ? 'Mark & replay' : 'Use label'}
                      </span>
                    </button>
                  ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
