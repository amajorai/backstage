/**
 * Other companies' logos, all taken from svgl (svgl.app).
 *
 * Logos with their own colours are files in /public/logos. Logos that are one
 * colour by design (Apple and MCP here, GitHub in icons.tsx) are drawn
 * instead, so they take the colour of the text around them and read in light
 * and dark.
 */

export type LogoFile = "claude" | "claude-code" | "linux" | "ryu" | "windows";

const FILES: Record<LogoFile, string> = {
  claude: "/logos/claude.svg",
  "claude-code": "/logos/claude-code.svg",
  linux: "/logos/linux.svg",
  // Ryu is our own: its app icon, not from svgl.
  ryu: "/logos/ryu.png",
  windows: "/logos/windows.svg",
};

export function LogoImage({
  lazy = false,
  name,
  size = 24,
}: {
  /** Fetch it only when it is about to be seen: for logos down the page. */
  lazy?: boolean;
  name: LogoFile;
  size?: number;
}) {
  return (
    // biome-ignore lint/performance/noImgElement: a tiny static logo needs no image optimiser.
    <img
      alt=""
      height={size}
      loading={lazy ? "lazy" : undefined}
      src={FILES[name]}
      width={size}
    />
  );
}

const APPLE_PATH =
  "M788.1 340.9c-5.8 4.5-108.2 62.2-108.2 190.5 0 148.4 130.3 200.9 134.2 202.2-.6 3.2-20.7 71.9-68.7 141.9-42.8 61.6-87.5 123.1-155.5 123.1s-85.5-39.5-164-39.5c-76.5 0-103.7 40.8-165.9 40.8s-105.6-57-155.5-127C46.7 790.7 0 663 0 541.8c0-194.4 126.4-297.5 250.8-297.5 66.1 0 121.2 43.4 162.7 43.4 39.5 0 101.1-46 176.3-46 28.5 0 130.9 2.6 198.3 99.2zm-234-181.5c31.1-36.9 53.1-88.1 53.1-139.3 0-7.1-.6-14.3-1.9-20.1-50.6 1.9-110.8 33.7-147.1 75.8-28.5 32.4-55.1 83.6-55.1 135.5 0 7.8 1.3 15.6 1.9 18.1 3.2.6 8.4 1.3 13.6 1.3 45.4 0 102.5-30.4 135.5-71.3z";

export function AppleLogo({ size = 24 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      height={size}
      viewBox="0 0 814 1000"
      width={size}
    >
      <path d={APPLE_PATH} />
    </svg>
  );
}

export function McpLogo({ size = 16 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      fillRule="evenodd"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <path d="M15.688 2.343a2.588 2.588 0 00-3.61 0l-9.626 9.44a.863.863 0 01-1.203 0 .823.823 0 010-1.18l9.626-9.44a4.313 4.313 0 016.016 0 4.116 4.116 0 011.204 3.54 4.3 4.3 0 013.609 1.18l.05.05a4.115 4.115 0 010 5.9l-8.706 8.537a.274.274 0 000 .393l1.788 1.754a.823.823 0 010 1.18.863.863 0 01-1.203 0l-1.788-1.753a1.92 1.92 0 010-2.754l8.706-8.538a2.47 2.47 0 000-3.54l-.05-.049a2.588 2.588 0 00-3.607-.003l-7.172 7.034-.002.002-.098.097a.863.863 0 01-1.204 0 .823.823 0 010-1.18l7.273-7.133a2.47 2.47 0 00-.003-3.537z" />
      <path d="M14.485 4.703a.823.823 0 000-1.18.863.863 0 00-1.204 0l-7.119 6.982a4.115 4.115 0 000 5.9 4.314 4.314 0 006.016 0l7.12-6.982a.823.823 0 000-1.18.863.863 0 00-1.204 0l-7.119 6.982a2.588 2.588 0 01-3.61 0 2.47 2.47 0 010-3.54l7.12-6.982z" />
    </svg>
  );
}
