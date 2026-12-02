// Which GitHub release the updater offers as a manual download, decided
// without the network so the rules are unit-tested. `use-app-updater.ts`
// fetches the releases and shows the result.

import {
  type GitHubRelease,
  normaliseTag,
  releaseTagUrl,
  semverGt,
} from "@/lib/github-releases";

/**
 * A release the in-app updater can't silently install (a beta pre-release, or a
 * version offered to an expired-license user). Surfaced as a notification that
 * links to the GitHub release page for a manual download.
 */
export interface ManualUpdate {
  version: string;
  url: string;
  body?: string;
  date?: string;
  prerelease: boolean;
}

export function toManualUpdate(release: GitHubRelease): ManualUpdate {
  const version = normaliseTag(release.tag_name);
  return {
    version,
    url: release.html_url || releaseTagUrl(version),
    body: release.body ?? undefined,
    date: release.published_at || undefined,
    prerelease: release.prerelease,
  };
}

/**
 * Beta opt-in: the newest pre-release, when it beats both the running version
 * and the stable update the silent updater found (null when it found none).
 */
export function betaOffer(
  release: GitHubRelease | null,
  currentVersion: string,
  stableUpdateVersion: string | null
): ManualUpdate | null {
  if (!release?.prerelease) {
    return null;
  }
  const version = normaliseTag(release.tag_name);
  const beatsCurrent = semverGt(version, currentVersion);
  const beatsStable =
    stableUpdateVersion === null || semverGt(version, stableUpdateVersion);
  return beatsCurrent && beatsStable ? toManualUpdate(release) : null;
}

/**
 * Expired update window: the newest release inside the window (already picked
 * by the caller), offered when it is newer than the running version.
 */
export function windowOffer(
  release: GitHubRelease | null,
  currentVersion: string
): ManualUpdate | null {
  if (!release) {
    return null;
  }
  return semverGt(normaliseTag(release.tag_name), currentVersion)
    ? toManualUpdate(release)
    : null;
}
