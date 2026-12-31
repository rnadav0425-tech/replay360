import { Cpu, ShieldCheck } from 'lucide-react';
import { LOCAL_PRIVACY_GUARANTEES } from '../privacy/privacyGuard';

export function MethodPrivacyScreen() {
  return (
    <main className="page-container" style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <header style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="eyebrow">Transparency &amp; Architecture</div>
        <h1 className="start-title" style={{ fontSize: 'clamp(24px, 2.8vw, 32px)' }}>
          How Replay 360 Measures Your Serve
        </h1>
        <p className="start-lead">
          Every number in Replay 360 comes directly from real pose landmarks detected in your
          browser—never from random generators, hardcoded scripts, or language-model guesses.
        </p>
      </header>

      <div className="method-grid">
        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <Cpu size={16} style={{ color: 'var(--accent-lime)' }} />
              <span>Milestone 1 Pipeline</span>
            </h2>
            <span className="badge badge-lime">Verified Local CV</span>
          </div>
          <div className="panel-body">
            <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              1. <strong>Real Frame Decoding:</strong> Your trimmed segment is stepped inside a
              local HTML5 video decoder, recording the browser’s actual decoded timestamps rather
              than assuming a fixed 30 or 60 fps rate.
            </p>
            <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              2. <strong>Self-Hosted MediaPipe Pose Landmarker:</strong> The Float16 Full pose
              model runs locally via WebAssembly (WebGL GPU with CPU fallback) to estimate 33
              anatomical joints and per-landmark visibility scores.
            </p>
            <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              3. <strong>Time-Aware Filtering &amp; Geometry:</strong> Tossing wrist elevation and
              aspect-corrected 2D knee interior angles are smoothed with a visibility-weighted
              Gaussian kernel parameterized in seconds (VFR-safe), then differentiated using real
              frame intervals.
            </p>
            <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              4. <strong>Honest Gating &amp; User Control:</strong> Missing people, occluded limbs,
              or minimal measurable motion produce explicit diagnostic warnings instead of fake
              findings. Athletes can override either timestamp manually at any time.
            </p>
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={16} style={{ color: 'var(--status-ok)' }} />
              <span>Athlete &amp; Youth Privacy First</span>
            </h2>
            <span className="badge badge-ok">Zero Uploads</span>
          </div>
          <div className="panel-body">
            {LOCAL_PRIVACY_GUARANTEES.map((g) => (
              <div key={g.id}>
                <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 3 }}>{g.title}</div>
                <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  {g.description}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Implementation Status Matrix</h2>
          <span className="badge">Honest Scope Tracker</span>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="status-table">
            <thead>
              <tr>
                <th>Capability</th>
                <th>Status</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Local video validation, aspect-safe preview &amp; trim</td>
                <td>
                  <span className="badge badge-ok">Implemented</span>
                </td>
                <td>Supports MP4, browser-playable MOV, WebM; portrait &amp; landscape safe.</td>
              </tr>
              <tr>
                <td>Self-hosted MediaPipe Pose Landmarker (WASM GPU/CPU)</td>
                <td>
                  <span className="badge badge-ok">Implemented</span>
                </td>
                <td>Zero third-party video transmission; explicit failure error with no fake fallback.</td>
              </tr>
              <tr>
                <td>Toss wrist peak vs. leg extension timing + manual override</td>
                <td>
                  <span className="badge badge-warn">Experimental</span>
                </td>
                <td>Requires validation across diverse real tennis serve footage and camera angles.</td>
              </tr>
              <tr>
                <td>Personalized coaching drills &amp; AI feedback layer</td>
                <td>
                  <span className="badge">Not Built Yet</span>
                </td>
                <td>Planned for a later milestone once CV measurements are rigorously validated.</td>
              </tr>
              <tr>
                <td>Ball tracking, racket head tracking, &amp; serve outcome</td>
                <td>
                  <span className="badge">Not Built Yet</span>
                </td>
                <td>Pose skeletons cannot track fast rackets or tennis balls; requires dedicated CV models.</td>
              </tr>
              <tr>
                <td>Synchronized side-by-side comparison &amp; progress history</td>
                <td>
                  <span className="badge">Not Built Yet</span>
                </td>
                <td>Planned after single-serve analysis meets founder quality bar.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
