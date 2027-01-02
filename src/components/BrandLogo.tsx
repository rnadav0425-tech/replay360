interface BrandLogoProps {
  size?: number;
  showWordmark?: boolean;
}

export function BrandLogo({ size = 28, showWordmark = true }: BrandLogoProps) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
      >
        <rect width="64" height="64" rx="14" fill="#141921" stroke="rgba(255,255,255,0.12)" strokeWidth="2" />
        <path
          d="M49.5 23.5A20 20 0 1 0 51.5 36"
          stroke="#F2F5F8"
          strokeWidth="3.8"
          strokeLinecap="round"
        />
        <path
          d="M51 15v9h-9"
          stroke="#D4FF2A"
          strokeWidth="3.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <polygon points="27,22 42,32 27,42" fill="#D4FF2A" />
      </svg>
      {showWordmark && (
        <span className="brand-wordmark">
          <span>Replay</span>
          <span className="brand-wordmark-num">360</span>
        </span>
      )}
    </span>
  );
}
