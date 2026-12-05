import { AppleLogo, LogoImage } from "@/components/landing/site/logos";

export interface DoorFile {
  /** What the file is, in plain words. */
  kind: string;
  name: string;
  size: number;
  url: string;
}

export interface DoorPlatform {
  files: DoorFile[];
  id: "windows" | "macos" | "linux";
  label: string;
  requirement: string;
}

export type PlatformId = DoorPlatform["id"];

// The logos come from svgl (svgl.app). Windows and Linux keep their own
// colours. Apple's logo is one colour by design, so it takes the colour of the
// tile it sits on.
export function PlatformIcon({
  id,
  size = 24,
}: {
  id: PlatformId;
  size?: number;
}) {
  if (id === "macos") {
    return <AppleLogo size={size} />;
  }
  return <LogoImage name={id} size={size} />;
}

export function megabytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// Phones get no door picked for them: there is no mobile build.
const PHONE = /android|iphone|ipad|ipod/;

/** The visitor's desktop platform, or null on a phone or when unsure. */
export function detectPlatform(): PlatformId | null {
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  const agent = navigator.userAgent.toLowerCase();
  if (PHONE.test(agent)) {
    return null;
  }
  const platform = (
    nav.userAgentData?.platform ??
    navigator.platform ??
    ""
  ).toLowerCase();
  if (platform.includes("win")) {
    return "windows";
  }
  if (platform.includes("mac")) {
    return "macos";
  }
  if (platform.includes("linux") || agent.includes("linux")) {
    return "linux";
  }
  return null;
}
