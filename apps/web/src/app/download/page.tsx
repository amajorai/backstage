import { GITHUB_URL } from "@/components/landing/content";
import { priceAt } from "@/components/landing/price";
import { SiteFrame } from "@/components/landing/site/site-frame";
import { pageMetadata } from "@/lib/page-metadata";
import type { DoorFile, DoorPlatform } from "./platforms";
import { StageDoor } from "./stage-door";

export const metadata = pageMetadata({
  title: "Download for Mac, Windows and Linux",
  description:
    "Download Backstage free: a screen recorder, video editor and thumbnail maker in one open-source desktop app. Installers for Windows 10+, macOS 11+ and Linux (AppImage, deb).",
  path: "/download",
});

interface GitHubAsset {
  browser_download_url: string;
  name: string;
  size: number;
}

interface GitHubRelease {
  assets: GitHubAsset[];
  published_at?: string;
  tag_name: string;
}

const PLATFORMS: Omit<DoorPlatform, "files">[] = [
  { id: "windows", label: "Windows", requirement: "Windows 10 or later" },
  { id: "macos", label: "macOS", requirement: "macOS 11 or later" },
  { id: "linux", label: "Linux", requirement: "64-bit Intel or AMD" },
];

const APPLE_SILICON = /aarch64|arm64/;

/** Which door a release file belongs behind, what to call it, and its order. */
function sortFile(
  name: string
): { id: DoorPlatform["id"]; kind: string; rank: number } | null {
  if (name.endsWith("-setup.exe")) {
    return { id: "windows", kind: "Installer (.exe)", rank: 0 };
  }
  if (name.endsWith(".msi")) {
    return { id: "windows", kind: "MSI package", rank: 1 };
  }
  if (name.endsWith(".dmg")) {
    return APPLE_SILICON.test(name)
      ? { id: "macos", kind: "Apple silicon (.dmg)", rank: 0 }
      : { id: "macos", kind: "Intel (.dmg)", rank: 1 };
  }
  if (name.endsWith(".AppImage")) {
    return { id: "linux", kind: "AppImage", rank: 0 };
  }
  if (name.endsWith(".deb")) {
    return { id: "linux", kind: "Debian and Ubuntu (.deb)", rank: 1 };
  }
  if (name.endsWith(".rpm")) {
    return { id: "linux", kind: "Fedora and RHEL (.rpm)", rank: 2 };
  }
  return null;
}

function formatDate(iso: string | undefined): string {
  if (!iso) {
    return "";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export default async function DownloadPage() {
  let release: GitHubRelease | null = null;

  try {
    const res = await fetch(
      "https://api.github.com/repos/amajorai/backstage/releases/latest",
      {
        // A new release shows here within 10 minutes. GitHub's recommended
        // headers; they also keyed this request apart from the hourly copy
        // that kept v1.5.3 after v2.0.0 was out.
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        next: { revalidate: 600 },
      }
    );
    if (res.ok) {
      release = await res.json();
    }
  } catch {
    // The page still renders, with every door pointing at GitHub.
  }

  const sorted = (release?.assets ?? []).flatMap((asset) => {
    const place = sortFile(asset.name);
    return place ? [{ ...place, asset }] : [];
  });

  const platforms: DoorPlatform[] = PLATFORMS.map((platform) => ({
    ...platform,
    files: sorted
      .filter((entry) => entry.id === platform.id)
      .sort((a, b) => a.rank - b.rank)
      .map(
        ({ asset, kind }): DoorFile => ({
          kind,
          name: asset.name,
          size: asset.size,
          url: asset.browser_download_url,
        })
      ),
  }));

  return (
    <SiteFrame cta={{ href: "/#pricing", label: `Buy for $${priceAt()}` }}>
      <StageDoor
        githubUrl={GITHUB_URL}
        platforms={platforms}
        released={formatDate(release?.published_at)}
        version={release?.tag_name ?? ""}
      />
    </SiteFrame>
  );
}
