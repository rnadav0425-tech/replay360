import type { MouseEvent } from 'react';
import type { ServeTimingAnalysis } from '../types/analysis';

interface TelemetryPlotProps {
  title: string;
  unit: string;
  accentColor: string;
  analysis: ServeTimingAnalysis;
  metric: 'wrist' | 'knee';
  currentTimeSec: number;
  onSeek: (timestampSec: number) => void;
}

export function TelemetryPlot({
  title,
  unit,
  accentColor,
  analysis,
  metric,
  currentTimeSec,
  onSeek,
}: TelemetryPlotProps) {
  const { series, tossWristPeak, legExtensionOnset } = analysis;
  const width = 340;
  const height = 112;
  const padL = 34;
  const padR = 10;
  const padT = 12;
  const padB = 22;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const validPoints = series
    .map((pt) => {
      const val =
        metric === 'wrist'
          ? pt.smoothedWristElevation !== null
            ? pt.smoothedWristElevation * 100
            : null
          : pt.smoothedKneeAngleDeg;
      return { t: pt.timestampSec, v: val };
    })
    .filter((p): p is { t: number; v: number } => p.v !== null);

  const tMin = series.length > 0 ? series[0].timestampSec : 0;
  const tMax = series.length > 1 ? series[series.length - 1].timestampSec : tMin + 1;
  const tSpan = Math.max(0.05, tMax - tMin);

  if (validPoints.length < 2) {
    return (
      <div className="telemetry-box">
        <div className="telemetry-head">
          <span>{title}</span>
          <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 11 }}>
            No valid signal
          </span>
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '14px 0' }}>
          Insufficient landmark visibility to plot this measurement.
        </div>
      </div>
    );
  }

  let vMin = Math.min(...validPoints.map((p) => p.v));
  let vMax = Math.max(...validPoints.map((p) => p.v));
  if (metric === 'knee') {
    vMin = Math.min(vMin - 6, 110);
    vMax = Math.max(vMax + 6, 180);
  } else {
    const pad = Math.max(4, (vMax - vMin) * 0.12);
    vMin = Math.max(0, vMin - pad);
    vMax = Math.min(100, vMax + pad);
  }
  const vSpan = Math.max(1, vMax - vMin);

  const xFor = (t: number) => padL + ((t - tMin) / tSpan) * plotW;
  const yFor = (v: number) => padT + (1 - (v - vMin) / vSpan) * plotH;

  const polylinePoints = validPoints.map((p) => `${xFor(p.t).toFixed(1)},${yFor(p.v).toFixed(1)}`).join(' ');

  const handleClick = (e: MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const frac = Math.max(0, Math.min(1, (relX - padL) / plotW));
    onSeek(tMin + frac * tSpan);
  };

  const playheadX = xFor(Math.max(tMin, Math.min(tMax, currentTimeSec)));

  return (
    <div className="telemetry-box">
      <div className="telemetry-head">
        <span>{title}</span>
        <span className="mono" style={{ color: accentColor, fontSize: 11 }}>
          {unit} · click to seek
        </span>
      </div>

      <svg
        className="telemetry-svg"
        viewBox={`0 0 ${width} ${height}`}
        onClick={handleClick}
        role="img"
        aria-label={`${title} measured over time`}
      >
        {/* Horizontal reference grid */}
        {[0, 0.5, 1].map((frac) => {
          const y = padT + frac * plotH;
          const labelVal = vMax - frac * vSpan;
          return (
            <g key={frac}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="rgba(255,255,255,0.08)"
                strokeWidth="1"
              />
              <text
                x={padL - 5}
                y={y + 3}
                textAnchor="end"
                fill="#6E7A8A"
                fontFamily="JetBrains Mono, monospace"
                fontSize="9"
              >
                {Math.round(labelVal)}
              </text>
            </g>
          );
        })}

        {/* Toss peak vertical marker */}
        {tossWristPeak.detected && tossWristPeak.timestampSec !== null && (
          <line
            x1={xFor(tossWristPeak.timestampSec)}
            y1={padT}
            x2={xFor(tossWristPeak.timestampSec)}
            y2={padT + plotH}
            stroke="#D4FF2A"
            strokeWidth="1.2"
            strokeDasharray="3 2"
          />
        )}

        {/* Leg extension onset vertical marker */}
        {legExtensionOnset.detected && legExtensionOnset.timestampSec !== null && (
          <line
            x1={xFor(legExtensionOnset.timestampSec)}
            y1={padT}
            x2={xFor(legExtensionOnset.timestampSec)}
            y2={padT + plotH}
            stroke="#4CC9F0"
            strokeWidth="1.2"
            strokeDasharray="3 2"
          />
        )}

        {/* Smoothed real data polyline */}
        <polyline
          points={polylinePoints}
          fill="none"
          stroke={accentColor}
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* Live playhead */}
        <line
          x1={playheadX}
          y1={padT - 3}
          x2={playheadX}
          y2={padT + plotH + 2}
          stroke="#F2F5F8"
          strokeWidth="1.25"
        />

        {/* X axis timestamp bounds */}
        <text
          x={padL}
          y={height - 5}
          fill="#6E7A8A"
          fontFamily="JetBrains Mono, monospace"
          fontSize="9"
        >
          {tMin.toFixed(2)}s
        </text>
        <text
          x={width - padR}
          y={height - 5}
          textAnchor="end"
          fill="#6E7A8A"
          fontFamily="JetBrains Mono, monospace"
          fontSize="9"
        >
          {tMax.toFixed(2)}s
        </text>
      </svg>
    </div>
  );
}
