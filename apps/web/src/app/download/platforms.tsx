import type { ReactNode } from "react";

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

const ICON_PATHS: Record<PlatformId, ReactNode> = {
  windows: (
    <path d="M0 0h11.377v11.372H0zm12.623 0H24v11.372H12.623zM0 12.623h11.377V24H0zm12.623 0H24V24H12.623z" />
  ),
  macos: (
    <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.054 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
  ),
  // A penguin drawn for this page: body, with the belly and eyes cut out.
  linux: (
    <path
      d="M12 1.5c-2.3 0-3.8 1.8-3.8 4.2 0 1.6.2 2.6-.8 4.2-1.5 2.4-3.4 4.9-3.4 7.8 0 .9.3 1.7.9 2.2-1 .5-1.5 1.1-1.5 1.7 0 .5.5.9 1.2.9h14.8c.7 0 1.2-.4 1.2-.9 0-.6-.5-1.2-1.5-1.7.6-.5.9-1.3.9-2.2 0-2.9-1.9-5.4-3.4-7.8-1-1.6-.8-2.6-.8-4.2 0-2.4-1.5-4.2-3.8-4.2zM10.5 5a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8zm3 0a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8zM12 10.2c1.9 0 3.7 3.3 3.7 6.6 0 2.3-1.5 3.7-3.7 3.7s-3.7-1.4-3.7-3.7c0-3.3 1.8-6.6 3.7-6.6z"
      fillRule="evenodd"
    />
  ),
};

export function PlatformIcon({ id }: { id: PlatformId }) {
  return (
    <svg aria-hidden="true" fill="currentColor" viewBox="0 0 24 24">
      {ICON_PATHS[id]}
    </svg>
  );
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
