interface RibBrandProps {
  tagline: string;
}

export function RibTitleBlock({ tagline }: RibBrandProps) {
  return (
    <div className="rib-brand-card">
      <svg
        width="148"
        height="52"
        viewBox="0 0 185 66"
        fill="none"
        role="img"
        aria-label="RIB"
        className="rib-wordmark-svg"
      >
        {/* Letter R (clean bold geometric sans-serif) */}
        <path
          d="M 10 8 H 33 C 43 8, 49 13.5, 49 22.5 C 49 29, 45.2 33.8, 39.2 35.6 L 50.5 51 H 38.8 L 28.8 36.8 H 20.5 V 51 H 10 V 8 Z M 20.5 16.2 V 28.8 H 31.8 C 36.2 28.8, 38.6 26.5, 38.6 22.5 C 38.6 18.4, 36.2 16.2, 31.8 16.2 H 20.5 Z"
          fill="#FFFFFF"
        />

        {/* Letter I */}
        <rect x="61" y="8" width="10.8" height="43" fill="#FFFFFF" />

        {/* Letter B (outer crisp white silhouette, slightly lifted on the right with the bow) */}
        <path
          d="M 85 8 H 114 C 124.5 8, 130.5 13, 130.5 20.8 C 130.5 25.6, 127.6 29.2, 122.4 30.8 C 129 32.3, 133 36.4, 133 42.4 C 133 49.5, 126.2 51, 115.2 51 H 85 V 8 Z"
          fill="#FFFFFF"
        />

        {/* Upper boat hull cutout inside B (pointed ice-blue hull silhouette) */}
        <path
          d="M 95.5 15.2 H 109.5 C 114.5 15.2, 118.8 17.5, 121.2 20.8 C 118.8 24.1, 114.5 26.4, 109.5 26.4 H 95.5 V 15.2 Z"
          fill="#071D49"
        />
        <path
          d="M 97.5 17.2 H 109 C 113 17.2, 116.5 18.8, 118.4 20.8 C 116.5 22.8, 113 24.4, 109 24.4 H 97.5 V 17.2 Z"
          fill="#82C8FF"
        />

        {/* Lower boat hull cutout inside B (pointed ice-blue hull silhouette) */}
        <path
          d="M 95.5 34.0 H 111.5 C 117 34.0, 121.5 36.4, 124.2 39.8 C 121.5 43.2, 117 45.6, 111.5 45.6 H 95.5 V 34.0 Z"
          fill="#071D49"
        />
        <path
          d="M 97.5 36.0 H 111 C 115.2 36.0, 118.8 37.7, 121.2 39.8 C 118.8 41.9, 115.2 43.6, 111 43.6 H 97.5 V 36.0 Z"
          fill="#82C8FF"
        />

        {/* Dynamic ice-blue bow swoosh sweeping up beneath the B */}
        <path
          d="M 8 56.5 Q 84 62, 152 46.5 L 144.5 57.5 Q 84 63.5, 8 56.5 Z"
          fill="#82C8FF"
        />
        {/* Three subtle vertical rib ticks along the swoosh */}
        <line
          x1="44"
          y1="56.5"
          x2="42.5"
          y2="63.5"
          stroke="#82C8FF"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
        <line
          x1="78"
          y1="57.2"
          x2="76.5"
          y2="64.2"
          stroke="#82C8FF"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
        <line
          x1="112"
          y1="54.2"
          x2="110.2"
          y2="61.5"
          stroke="#82C8FF"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
      </svg>
      <div className="rib-brand-tagline">{tagline}</div>
    </div>
  );
}
