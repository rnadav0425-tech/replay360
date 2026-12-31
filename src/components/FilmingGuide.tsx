export function FilmingGuide() {
  return (
    <section className="guide-panel" aria-labelledby="filming-guide-heading">
      <div className="guide-header">
        <h2 id="filming-guide-heading" className="guide-title">
          Serve Filming Guide
        </h2>
        <span className="badge">Side View · 60 FPS Ideal</span>
      </div>

      <div className="guide-diagram-wrap">
        <svg
          className="guide-diagram-svg"
          viewBox="0 0 560 250"
          fill="none"
          role="img"
          aria-label="Illustration showing ideal side-on camera position 6 to 8 meters from the server with full body and tossing hand inside the frame"
        >
          {/* Court baseline and surface reference */}
          <rect x="16" y="16" width="528" height="218" rx="10" fill="#0B0E13" stroke="rgba(255,255,255,0.08)" />
          <line x1="36" y1="196" x2="524" y2="196" stroke="rgba(255,255,255,0.16)" strokeWidth="1.5" />
          {/* Baseline tick */}
          <line x1="395" y1="191" x2="395" y2="201" stroke="#D4FF2A" strokeWidth="2" />
          <text x="395" y="216" textAnchor="middle" fill="#6E7A8A" fontFamily="JetBrains Mono, monospace" fontSize="10">
            BASELINE
          </text>

          {/* Camera FOV cone */}
          <polygon
            points="108,132 346,42 346,204"
            fill="rgba(212, 255, 42, 0.05)"
            stroke="rgba(212, 255, 42, 0.28)"
            strokeWidth="1"
            strokeDasharray="4 4"
          />

          {/* Framing clearance box around athlete */}
          <rect
            x="336"
            y="40"
            width="124"
            height="164"
            rx="6"
            stroke="rgba(76, 201, 240, 0.45)"
            strokeWidth="1.25"
            strokeDasharray="5 4"
            fill="rgba(76, 201, 240, 0.03)"
          />
          <text x="398" y="33" textAnchor="middle" fill="#4CC9F0" fontFamily="JetBrains Mono, monospace" fontSize="9.5">
            HEADROOM ABOVE TOSSING WRIST
          </text>

          {/* Camera tripod at waist/chest height */}
          <line x1="88" y1="142" x2="72" y2="196" stroke="#8A97A8" strokeWidth="2" strokeLinecap="round" />
          <line x1="88" y1="142" x2="88" y2="196" stroke="#8A97A8" strokeWidth="2" strokeLinecap="round" />
          <line x1="88" y1="142" x2="104" y2="196" stroke="#8A97A8" strokeWidth="2" strokeLinecap="round" />
          <rect x="74" y="122" width="28" height="20" rx="4" fill="#1E2530" stroke="#F2F5F8" strokeWidth="1.5" />
          <polygon points="102,127 112,123 112,141 102,137" fill="#D4FF2A" />
          <text x="88" y="112" textAnchor="middle" fill="#F2F5F8" fontFamily="JetBrains Mono, monospace" fontSize="10">
            CAMERA
          </text>
          <text x="88" y="216" textAnchor="middle" fill="#6E7A8A" fontFamily="JetBrains Mono, monospace" fontSize="9.5">
            WAIST–CHEST HIGH
          </text>

          {/* Distance measurement arrow */}
          <line x1="122" y1="184" x2="326" y2="184" stroke="#A3AEBC" strokeWidth="1" />
          <polygon points="122,184 129,180.5 129,187.5" fill="#A3AEBC" />
          <polygon points="326,184 319,180.5 319,187.5" fill="#A3AEBC" />
          <rect x="186" y="173" width="76" height="19" rx="4" fill="#11151B" stroke="rgba(255,255,255,0.12)" />
          <text x="224" y="186" textAnchor="middle" fill="#F2F5F8" fontFamily="JetBrains Mono, monospace" fontSize="10">
            6–8m · 20ft
          </text>

          {/* Clean geometric athlete silhouette in trophy / toss position */}
          {/* Head */}
          <circle cx="394" cy="96" r="8.5" stroke="#F2F5F8" strokeWidth="2" fill="#161C24" />
          {/* Torso */}
          <line x1="394" y1="105" x2="390" y2="142" stroke="#F2F5F8" strokeWidth="2.6" strokeLinecap="round" />
          {/* Tossing arm extended upward (lime highlight) */}
          <polyline
            points="394,111 407,85 415,58"
            stroke="#D4FF2A"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="415" cy="58" r="4.5" fill="#D4FF2A" />
          {/* Subtle tennis ball above hand with dashed separation cue */}
          <circle cx="422" cy="45" r="3" stroke="#D4FF2A" strokeWidth="1.2" strokeDasharray="2 1" />
          {/* Racket arm cocked */}
          <polyline
            points="392,113 374,118 366,102"
            stroke="#8A97A8"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Bent legs (cyan highlight for knee flexion angle) */}
          <polyline
            points="390,142 405,167 398,195"
            stroke="#4CC9F0"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <polyline
            points="390,142 379,169 374,195"
            stroke="rgba(76, 201, 240, 0.55)"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="405" cy="167" r="4" fill="#4CC9F0" />

          {/* Callout annotations */}
          <line x1="422" y1="58" x2="470" y2="58" stroke="rgba(212,255,42,0.5)" strokeWidth="1" />
          <text x="475" y="61" fill="#D4FF2A" fontFamily="JetBrains Mono, monospace" fontSize="9.5">
            TOSS WRIST
          </text>

          <line x1="411" y1="167" x2="470" y2="167" stroke="rgba(76,201,240,0.5)" strokeWidth="1" />
          <text x="475" y="170" fill="#4CC9F0" fontFamily="JetBrains Mono, monospace" fontSize="9.5">
            KNEE ANGLE
          </text>

          {/* Sun / lighting cue */}
          <circle cx="56" cy="52" r="10" stroke="#F5B942" strokeWidth="1.5" fill="rgba(245,185,66,0.1)" />
          <text x="74" y="55" fill="#A3AEBC" fontFamily="JetBrains Mono, monospace" fontSize="9.5">
            LIGHT BEHIND CAMERA
          </text>
        </svg>
      </div>

      <div className="guide-rules">
        <div className="guide-rule">
          <div className="guide-rule-label">01 · Camera Angle</div>
          <div className="guide-rule-title">Open Side Profile (90° to baseline)</div>
          <p className="guide-rule-text">
            Film from the player’s chest/tossing-arm side so knee bend and vertical wrist travel are cleanly visible in 2D.
          </p>
        </div>

        <div className="guide-rule">
          <div className="guide-rule-label">02 · Framing</div>
          <div className="guide-rule-title">Shoes to Full Tossing Reach</div>
          <p className="guide-rule-text">
            Keep both feet and the raised tossing hand inside the frame with margin at top and bottom. Portrait or landscape both work.
          </p>
        </div>

        <div className="guide-rule">
          <div className="guide-rule-label">03 · Stability &amp; Rate</div>
          <div className="guide-rule-title">Steady Camera, 60 FPS Preferred</div>
          <p className="guide-rule-text">
            Use a tripod or steady mount. Higher frame rates reduce timing uncertainty (30 fps ≈ ±33 ms; 60 fps ≈ ±17 ms).
          </p>
        </div>

        <div className="guide-rule">
          <div className="guide-rule-label">04 · Lighting &amp; Visibility</div>
          <div className="guide-rule-title">Unobstructed Single Athlete</div>
          <p className="guide-rule-text">
            Keep the sun behind the camera, avoid fence slats covering ankles or knees, and keep only the server in the foreground.
          </p>
        </div>
      </div>
    </section>
  );
}
