// The latest Backstage release on GitHub: the files the download page lists,
// and the version and date the sitemap and the structured data report.

export interface GitHubAsset {
  browser_download_url: string;
  name: string;
  size: number;
}

export interface GitHubRelease {
  assets: GitHubAsset[];
  published_at?: string;
  tag_name: string;
}

const LATEST_RELEASE_URL =
  "https://api.github.com/repos/amajorai/backstage/releases/latest";

const REPO_URL = "https://github.com/amajorai/backstage";

// The list that the in-app update reads. It is a plain file, so GitHub's limit
// on questions per hour does not count for it.
const UPDATE_LIST_URL = `${REPO_URL}/releases/latest/download/latest.json`;

/** The installers every release has: .github/actions/desktop-targets/targets.json. */
const installerNames = (version: string) => [
  `Backstage_${version}_x64-setup.exe`,
  `Backstage_${version}_x64_en-US.msi`,
  `Backstage_${version}_aarch64.dmg`,
  `Backstage_${version}_x64.dmg`,
  `Backstage_${version}_amd64.AppImage`,
  `Backstage_${version}_amd64.deb`,
  `Backstage-${version}-1.x86_64.rpm`,
];

const VERSION = /^\d+\.\d+\.\d+$/;

/** The latest release as the update list knows it: without the file sizes. */
async function fetchFromUpdateList(): Promise<GitHubRelease | null> {
  try {
    const res = await fetch(UPDATE_LIST_URL, { next: { revalidate: 600 } });
    if (!res.ok) {
      return null;
    }
    const list = (await res.json()) as { pub_date?: string; version?: string };
    const version = list.version ?? "";
    if (!VERSION.test(version)) {
      return null;
    }
    return {
      assets: installerNames(version).map((name) => ({
        browser_download_url: `${REPO_URL}/releases/download/v${version}/${name}`,
        name,
        size: 0,
      })),
      published_at: list.pub_date,
      tag_name: `v${version}`,
    };
  } catch {
    return null;
  }
}

/**
 * The latest release, or null when GitHub is unreachable. Every caller shares
 * one cached copy, refreshed every 10 minutes. The site shares its address
 * with others, so GitHub at times refuses the first question; the update list
 * then answers, and the downloads stay on the page.
 */
export async function fetchLatestRelease(): Promise<GitHubRelease | null> {
  return (await fetchFromApi()) ?? (await fetchFromUpdateList());
}

async function fetchFromApi(): Promise<GitHubRelease | null> {
  try {
    const res = await fetch(LATEST_RELEASE_URL, {
      // A new release shows within 10 minutes. GitHub's recommended headers;
      // they also keyed this request apart from the hourly copy that kept
      // v1.5.3 after v2.0.0 was out.
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      next: { revalidate: 600 },
    });
    return res.ok ? ((await res.json()) as GitHubRelease) : null;
  } catch {
    return null;
  }
}

const LEADING_V = /^v/;

/** "v2.0.9" becomes "2.0.9"; an empty or missing tag gives undefined. */
export function releaseVersion(
  release: Pick<GitHubRelease, "tag_name"> | null
): string | undefined {
  const version = release?.tag_name?.replace(LEADING_V, "").trim();
  return version || undefined;
}

/** The release's publication date, or undefined when it is missing or bad. */
export function releaseDate(
  release: Pick<GitHubRelease, "published_at"> | null
): Date | undefined {
  if (!release?.published_at) {
    return;
  }
  const date = new Date(release.published_at);
  return Number.isNaN(date.getTime()) ? undefined : date;
}
