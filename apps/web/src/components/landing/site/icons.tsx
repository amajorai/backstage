export function GitHubIcon({ size = 15 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <path d="M12 .5A12 12 0 0 0 0 12.5a12 12 0 0 0 8.2 11.4c.6.1.8-.3.8-.6v-2.1c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1.1-.8.1-.8.1-.8 1.3.1 1.9 1.3 1.9 1.3 1.1 1.9 2.9 1.4 3.7 1 .1-.8.4-1.4.7-1.7-2.7-.3-5.5-1.3-5.5-6 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.7 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.7-2.8 5.7-5.5 6 .4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 24 12.5 12 12 0 0 0 12 .5Z" />
    </svg>
  );
}

const INK = "#1c1a1a";
const RED = "#ff5a47";
const YELLOW = "#ffc83d";

/**
 * The Backstage mark: someone backstage, peeking out from behind the red
 * curtain, drawn like the cast. At 32px and under the folds, fingers, smile
 * and eye glints drop out so the face still reads.
 */
export function BackstageMark({ size = 28 }: { size?: number }) {
  // The clip is the same rounded square at every size, so a fixed id is safe
  // to repeat and matches between the server render and hydration.
  const clip = "bs-mark-clip";
  const small = size <= 32;
  const eye = (x: number, y: number, rx: number, ry: number) => (
    <g key={x}>
      <ellipse cx={x} cy={y} fill={INK} rx={rx} ry={ry} />
      {small ? null : (
        <circle
          cx={x + rx * 0.35}
          cy={y - ry * 0.38}
          fill="#fff"
          r={rx * 0.36}
        />
      )}
    </g>
  );
  return (
    <svg aria-hidden="true" height={size} viewBox="0 0 512 512" width={size}>
      <defs>
        <clipPath id={clip}>
          <rect height="512" rx="116" width="512" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <rect fill={INK} height="512" width="512" />
        <circle cx="346" cy="282" fill={YELLOW} r="132" />
        {small ? (
          [eye(334, 268, 23, 31), eye(408, 268, 23, 31)]
        ) : (
          <>
            <path
              d="M346 414 a132 132 0 0 0 130 -108 a150 150 0 0 1 -150 92 z"
              fill="#f0a92a"
              opacity="0.55"
            />
            {[eye(328, 262, 17, 23), eye(400, 262, 17, 23)]}
            <circle cx="430" cy="316" fill={RED} opacity="0.35" r="16" />
            <path
              d="M344 322 q30 26 60 0"
              fill="none"
              stroke={INK}
              strokeLinecap="round"
              strokeWidth="15"
            />
          </>
        )}
        <path d="M0 0 H268 C226 150 214 330 300 512 H0 Z" fill={RED} />
        {small ? null : (
          <>
            <path
              d="M112 0 H162 C140 180 150 350 204 512 H154 C108 350 96 180 112 0 Z"
              fill="#d9402a"
            />
            <path
              d="M40 0 H62 C52 170 58 340 88 512 H70 C38 340 30 170 40 0 Z"
              fill="#ff8170"
              opacity="0.6"
            />
            {[346, 378, 410].map((y, i) => (
              <rect
                fill={YELLOW}
                height="28"
                key={y}
                rx="14"
                width="44"
                x={230 + i * 6}
                y={y}
              />
            ))}
          </>
        )}
      </g>
    </svg>
  );
}
