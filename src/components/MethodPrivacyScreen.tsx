import { Cpu, ShieldCheck } from 'lucide-react';
import { LOCAL_PRIVACY_GUARANTEES } from '../privacy/privacyGuard';

interface MethodPrivacyScreenProps {
  onOpenLocalReference?: () => void;
}

export function MethodPrivacyScreen({ onOpenLocalReference }: MethodPrivacyScreenProps = {}) {
  return (
    <main className="page-container" style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      <header style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <h1 className="start-title" style={{ fontSize: 'clamp(24px, 2.8vw, 32px)' }}>
          Privacy &amp; How It Works
        </h1>
        <p className="start-lead">
          Replay 360 runs pose tracking directly inside your browser so your practice footage stays
          on your own device.
        </p>
      </header>

      <div className="method-grid">
        <section className="panel">
          <div className="panel-header">
            <h2
              className="panel-title"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
            >
              <ShieldCheck size={16} style={{ color: 'var(--status-ok)' }} />
              <span>Your video stays on your device</span>
            </h2>
          </div>
          <div className="panel-body">
            {LOCAL_PRIVACY_GUARANTEES.map((g) => (
              <div key={g.id}>
                <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 3 }}>{g.title}</div>
                <p
                  style={{
                    margin: 0,
                    fontSize: 12.5,
                    color: 'var(--text-secondary)',
                    lineHeight: 1.5,
                  }}
                >
                  {g.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2
              className="panel-title"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
            >
              <Cpu size={16} style={{ color: 'var(--accent-lime)' }} />
              <span>What Replay 360 measures</span>
            </h2>
          </div>
          <div className="panel-body">
            <p
              style={{
                margin: 0,
                fontSize: 13,
                color: 'var(--text-secondary)',
                lineHeight: 1.6,
              }}
            >
              <strong>1. Serve timing (automatic + editable):</strong> Tracks your tossing wrist’s
              highest visible frame and your left and right knee angles independently so leg
              occlusion never mimics movement. You can inspect and correct either marker on any
              frame.
            </p>
            <p
              style={{
                margin: 0,
                fontSize: 13,
                color: 'var(--text-secondary)',
                lineHeight: 1.6,
              }}
            >
              <strong>2. Forehand contact review (player-marked + pose guide):</strong> You pick the
              near-contact frame on each swing and optionally mark the ball point; the on-device
              pose model adds a vertical hip-midpoint guide so you can compare your reference swing
              against up to 3 follow-ups in consistent upright image units.
            </p>
            <p
              style={{
                margin: 0,
                fontSize: 13,
                color: 'var(--text-secondary)',
                lineHeight: 1.6,
              }}
            >
              <strong>3. Honest limits:</strong> Single-camera 2D views depend on camera angle and
              framing. Replay 360 does not automatically track the tennis ball, ball speed, spin,
              racket path, or where a shot lands. Coach recaps are generated locally on your device
              with frame images turned off by default.
            </p>
          </div>
        </section>
      </div>

      {onOpenLocalReference && (
        <section className="panel" style={{ padding: '14px 16px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <strong style={{ fontSize: 13.5, color: 'var(--text-primary)' }}>
                Optional local reference viewer
              </strong>
              <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Privately play and step through a permitted serve clip stored on your own device
                without uploading it.
              </p>
            </div>
            <button
              id="btn-method-open-local-ref"
              type="button"
              className="btn btn-sm"
              onClick={onOpenLocalReference}
            >
              Open a reference clip on this device
            </button>
          </div>
        </section>
      )}

      <footer
        id="method-build-info"
        className="panel"
        style={{
          padding: '10px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
          fontSize: 12,
          color: 'var(--text-muted)',
        }}
      >
        <span>Replay 360 Prototype Build</span>
        <span className="mono">
          {typeof __REPLAY360_BUILD_BRANCH__ !== 'undefined' ? __REPLAY360_BUILD_BRANCH__ : 'local'}{' '}
          ·{' '}
          {typeof __REPLAY360_BUILD_COMMIT__ !== 'undefined' ? __REPLAY360_BUILD_COMMIT__ : 'dev'} ·{' '}
          {typeof __REPLAY360_BUILD_TIME__ !== 'undefined'
            ? __REPLAY360_BUILD_TIME__.slice(0, 16).replace('T', ' ') + ' UTC'
            : ''}
        </span>
      </footer>
    </main>
  );
}
