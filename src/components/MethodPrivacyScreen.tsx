import { Cpu, ShieldCheck } from 'lucide-react';
import { LOCAL_PRIVACY_GUARANTEES } from '../privacy/privacyGuard';

export function MethodPrivacyScreen() {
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
              <strong>1. Tossing hand at its highest:</strong> Tracks the vertical motion of your
              tossing wrist (not the tennis ball) and looks for a clear upward lift followed by a
              completed peak.
            </p>
            <p
              style={{
                margin: 0,
                fontSize: 13,
                color: 'var(--text-secondary)',
                lineHeight: 1.6,
              }}
            >
              <strong>2. Knees begin to straighten:</strong> Tracks your left and right knee angles
              independently so leg occlusion never mimics movement, then looks for sustained opening
              out of your trophy bend.
            </p>
            <p
              style={{
                margin: 0,
                fontSize: 13,
                color: 'var(--text-secondary)',
                lineHeight: 1.6,
              }}
            >
              <strong>3. Honest limits:</strong> Single-camera 2D angles depend on camera position,
              and Replay 360 does not track the tennis ball, racket head, or where the serve lands.
              You can always step through the frames yourself and adjust either marker.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
