export function FilmingGuide() {
  return (
    <div className="guide-content">
      <div className="guide-diagram-wrap">
        <svg
          className="guide-diagram-svg"
          viewBox="0 0 640 280"
          fill="none"
          role="img"
          aria-label="Side-view court illustration showing ideal camera setup 6 to 8 meters away at waist-to-chest height, capturing the full player from shoes to well above the tossing hand"
        >
          {/* Studio court frame */}
          <rect
            x="12"
            y="12"
            width="616"
            height="256"
            rx="12"
            fill="#0A0D12"
            stroke="rgba(255,255,255,0.08)"
          />

          {/* Subtle court floor plane */}
          <rect x="24" y="216" width="592" height="40" rx="6" fill="#10181F" />
          <line x1="24" y1="216" x2="616" y2="216" stroke="rgba(255,255,255,0.22)" strokeWidth="1.5" />

          {/* Baseline marker under server */}
          <line x1="468" y1="211" x2="468" y2="221" stroke="#D4FF2A" strokeWidth="2.5" />
          <text
            x="468"
            y="241"
            textAnchor="middle"
            fill="#8D9AA8"
            fontFamily="JetBrains Mono, monospace"
            fontSize="10"
          >
            BASELINE
          </text>

          {/* Camera Field of View */}
          <polygon
            points="126,142 366,30 366,226"
            fill="rgba(212, 255, 42, 0.045)"
            stroke="rgba(212, 255, 42, 0.25)"
            strokeWidth="1"
            strokeDasharray="4 4"
          />

          {/* Clear framing box with top headroom & bottom shoe clearance */}
          <rect
            x="366"
            y="30"
            width="158"
            height="196"
            rx="8"
            fill="rgba(76, 201, 240, 0.035)"
            stroke="rgba(76, 201, 240, 0.48)"
            strokeWidth="1.4"
            strokeDasharray="6 4"
          />
          {/* Headroom bracket */}
          <line x1="382" y1="38" x2="508" y2="38" stroke="rgba(212,255,42,0.45)" strokeWidth="1" strokeDasharray="3 3" />
          <text
            x="445"
            y="24"
            textAnchor="middle"
            fill="#4CC9F0"
            fontFamily="JetBrains Mono, monospace"
            fontSize="10"
            fontWeight="600"
          >
            KEEP SPACE ABOVE TOSSING HAND
          </text>

          {/* Phone / Camera on Tripod (waist-to-chest height) */}
          <g>
            {/* Tripod legs */}
            <line x1="100" y1="154" x2="78" y2="216" stroke="#7A8796" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="100" y1="154" x2="100" y2="216" stroke="#7A8796" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="100" y1="154" x2="122" y2="216" stroke="#7A8796" strokeWidth="2.4" strokeLinecap="round" />
            {/* Mount + phone/camera body */}
            <rect x="86" y="128" width="28" height="24" rx="5" fill="#1C232D" stroke="#E8EEF4" strokeWidth="1.6" />
            <circle cx="100" cy="140" r="5" fill="#0B0D10" stroke="#D4FF2A" strokeWidth="1.5" />
            <polygon points="116,134 128,130 128,150 116,146" fill="#D4FF2A" />
            <text
              x="100"
              y="116"
              textAnchor="middle"
              fill="#F2F5F8"
              fontFamily="JetBrains Mono, monospace"
              fontSize="10.5"
              fontWeight="600"
            >
              SIDE CAMERA
            </text>
            <text
              x="100"
              y="241"
              textAnchor="middle"
              fill="#8D9AA8"
              fontFamily="JetBrains Mono, monospace"
              fontSize="9.5"
            >
              WAIST–CHEST HIGH
            </text>
          </g>

          {/* Unified framing rule callout instead of conflicting fixed distances */}
          <rect x="150" y="190" width="194" height="21" rx="5" fill="#141921" stroke="rgba(255,255,255,0.14)" />
          <text
            x="247"
            y="204"
            textAnchor="middle"
            fill="#F2F5F8"
            fontFamily="JetBrains Mono, monospace"
            fontSize="9.5"
          >
            FIT SHOES + RAISED HAND
          </text>

          {/* Clean proportional anatomical tennis server silhouette in trophy load */}
          <g>
            <ellipse cx="442" cy="216" rx="34" ry="4.5" fill="rgba(0,0,0,0.45)" />
            <path d="M436 150 L424 181 L416 212" stroke="#35687A" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
            <ellipse cx="419" cy="214" rx="9" ry="3.5" fill="#35687A" />
            <path d="M446 150 L463 179 L455 212" stroke="#24313E" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M446 150 L463 179 L455 212" stroke="#4CC9F0" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="463" cy="179" r="5" fill="#4CC9F0" stroke="#0B0D10" strokeWidth="1.5" />
            <ellipse cx="458" cy="214" rx="10" ry="3.8" fill="#E2E8F0" />
            <path d="M434 106 C434 101 452 101 455 108 L451 152 L433 152 Z" fill="#27313D" stroke="#C9D4DF" strokeWidth="1.5" strokeLinejoin="round" />
            <circle cx="447" cy="91" r="10.5" fill="#27313D" stroke="#F2F5F8" strokeWidth="1.6" />
            <path d="M436 112 L414 121 L406 104" stroke="#8E9BA8" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
            <line x1="406" y1="104" x2="399" y2="88" stroke="#A3AEBC" strokeWidth="2.5" strokeLinecap="round" />
            <ellipse cx="395" cy="76" rx="8.5" ry="13" transform="rotate(-20 395 76)" stroke="#D0D8E2" strokeWidth="2" fill="rgba(255,255,255,0.04)" />
            <path d="M451 111 L465 86 L474 58" stroke="#2A341C" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M451 111 L465 86 L474 58" stroke="#D4FF2A" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="474" cy="58" r="5" fill="#D4FF2A" stroke="#0B0D10" strokeWidth="1.5" />
            <circle cx="481" cy="43" r="3.5" fill="#D4FF2A" opacity="0.55" />
          </g>

          <line x1="482" y1="58" x2="534" y2="58" stroke="rgba(212,255,42,0.55)" strokeWidth="1.1" />
          <text x="539" y="61" fill="#D4FF2A" fontFamily="JetBrains Mono, monospace" fontSize="9.5" fontWeight="600">
            TOSS WRIST
          </text>
          <line x1="471" y1="179" x2="534" y2="179" stroke="rgba(76,201,240,0.55)" strokeWidth="1.1" />
          <text x="539" y="182" fill="#4CC9F0" fontFamily="JetBrains Mono, monospace" fontSize="9.5" fontWeight="600">
            KNEE BEND
          </text>
          <circle cx="52" cy="46" r="9" stroke="#F5B942" strokeWidth="1.5" fill="rgba(245,185,66,0.12)" />
          <text x="69" y="49" fill="#A3AEBC" fontFamily="JetBrains Mono, monospace" fontSize="9.5">
            LIGHT BEHIND CAMERA
          </text>
        </svg>
      </div>

      {/* Visual comparison: Good framing vs Cropped wrist vs Hidden knees */}
      <div className="guide-framing-compare" aria-label="Good framing versus common framing errors">
        <div className="guide-framing-tile is-good">
          <svg viewBox="0 0 100 90" aria-hidden="true">
            <rect x="6" y="6" width="88" height="78" rx="5" fill="#0B0D10" stroke="#D4FF2A" strokeWidth="1.4" />
            <line x1="14" y1="78" x2="86" y2="78" stroke="rgba(255,255,255,0.22)" />
            <circle cx="50" cy="30" r="5" fill="#E5ECF4" />
            <line x1="50" y1="35" x2="50" y2="55" stroke="#E5ECF4" strokeWidth="3" strokeLinecap="round" />
            <line x1="50" y1="38" x2="64" y2="18" stroke="#D4FF2A" strokeWidth="2.6" strokeLinecap="round" />
            <circle cx="64" cy="18" r="3.5" fill="#D4FF2A" />
            <polyline points="50,55 58,66 51,77" fill="none" stroke="#38BDF8" strokeWidth="2.6" strokeLinecap="round" />
            <circle cx="58" cy="66" r="3" fill="#38BDF8" />
          </svg>
          <strong>Good framing</strong>
          <span>Shoes + knees + space above raised hand.</span>
        </div>

        <div className="guide-framing-tile is-bad">
          <svg viewBox="0 0 100 90" aria-hidden="true">
            <rect x="6" y="18" width="88" height="66" rx="5" fill="#0B0D10" stroke="#F87171" strokeWidth="1.4" />
            <rect x="6" y="2" width="88" height="15" rx="3" fill="rgba(248,113,113,0.16)" stroke="#F87171" strokeDasharray="3 2" />
            <circle cx="50" cy="32" r="5" fill="#E5ECF4" />
            <line x1="50" y1="37" x2="50" y2="57" stroke="#E5ECF4" strokeWidth="3" strokeLinecap="round" />
            <line x1="50" y1="40" x2="65" y2="10" stroke="#F87171" strokeWidth="2.4" strokeDasharray="3 2" strokeLinecap="round" />
            <polyline points="50,57 58,68 51,79" fill="none" stroke="#38BDF8" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
          <strong>Cropped wrist</strong>
          <span>Top edge cuts off tossing hand peak.</span>
        </div>

        <div className="guide-framing-tile is-bad">
          <svg viewBox="0 0 100 90" aria-hidden="true">
            <rect x="6" y="6" width="88" height="58" rx="5" fill="#0B0D10" stroke="#F87171" strokeWidth="1.4" />
            <rect x="6" y="65" width="88" height="20" rx="3" fill="rgba(248,113,113,0.16)" stroke="#F87171" strokeDasharray="3 2" />
            <circle cx="50" cy="30" r="5" fill="#E5ECF4" />
            <line x1="50" y1="35" x2="50" y2="55" stroke="#E5ECF4" strokeWidth="3" strokeLinecap="round" />
            <line x1="50" y1="38" x2="64" y2="18" stroke="#D4FF2A" strokeWidth="2.6" strokeLinecap="round" />
            <polyline points="50,55 58,72 51,82" fill="none" stroke="#F87171" strokeWidth="2.4" strokeDasharray="3 2" strokeLinecap="round" />
          </svg>
          <strong>Hidden knees</strong>
          <span>Bottom edge cuts off knees and shoes.</span>
        </div>
      </div>

      <div className="guide-rules">
        <div className="guide-rule">
          <div className="guide-rule-label">Side Angle</div>
          <div className="guide-rule-title">Film from your open side</div>
          <p className="guide-rule-text">
            Set the phone square to the baseline on your chest/tossing-arm side so knee bend and hand lift stay clear.
          </p>
        </div>

        <div className="guide-rule">
          <div className="guide-rule-label">Full Frame</div>
          <div className="guide-rule-title">Shoes to above your tossing hand</div>
          <p className="guide-rule-text">
            Move back until your shoes and fully raised tossing hand fit with space above.
          </p>
        </div>

        <div className="guide-rule">
          <div className="guide-rule-label">Steady &amp; Smooth</div>
          <div className="guide-rule-title">Prop your phone, 60 fps if available</div>
          <p className="guide-rule-text">
            Lean against a fence/tripod at waist-to-chest height. You can record 3 serves in one continuous clip.
          </p>
        </div>

        <div className="guide-rule">
          <div className="guide-rule-label">Clear View</div>
          <div className="guide-rule-title">Unblocked single player</div>
          <p className="guide-rule-text">
            Keep the sun behind the camera and avoid net posts or fence bars crossing your knees or ankles.
          </p>
        </div>
      </div>
    </div>
  );
}
