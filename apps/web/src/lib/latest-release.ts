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

/**
 * The latest release, or null when GitHub is unreachable or answers with an
 * error. Every caller shares one cached copy, refreshed every 10 minutes.
 */
export async function fetchLatestRelease(): Promise<GitHubRelease | null> {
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
