interface RibBrandProps {
  tagline: string;
}

export function RibTitleBlock({ tagline }: RibBrandProps) {
  return (
    <div className="rib-brand-card">
      <svg
        width="44"
        height="44"
        viewBox="0 0 64 64"
        fill="none"
        role="img"
        aria-label="RIB"
        className="rib-brand-mark"
      >
        <rect x="9" y="48.5" width="46" height="3.2" rx="1.6" fill="#82C8FF" />
        <rect x="16" y="43.5" width="9.5" height="5.5" rx="1" fill="#82C8FF" />
        <rect x="33.5" y="43.5" width="9.5" height="5.5" rx="1" fill="#82C8FF" />
        <path
          d="M 9 25 L 14.5 42.5 L 41.5 42.5 Q 50 40.5 55.5 19"
          stroke="#FFFFFF"
          strokeWidth="4.0"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M 9 25 Q 34 31 55.5 19"
          stroke="#FFFFFF"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d="M 22.5 42 Q 23.2 34.5 20.0 27.0"
          stroke="#FFFFFF"
          strokeWidth="2.9"
          strokeLinecap="round"
        />
        <path
          d="M 32.5 42 Q 33.4 34.0 30.2 27.1"
          stroke="#FFFFFF"
          strokeWidth="2.9"
          strokeLinecap="round"
        />
        <path
          d="M 42.0 41.4 Q 44.0 33.0 41.0 25.0"
          stroke="#FFFFFF"
          strokeWidth="2.9"
          strokeLinecap="round"
        />
      </svg>
      <div className="rib-brand-text">
        <div className="rib-wordmark">RIB</div>
        <div className="rib-brand-tagline">{tagline}</div>
      </div>
    </div>
  );
}
