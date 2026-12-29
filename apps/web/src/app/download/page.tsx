import { JsonLd } from "@/components/json-ld";
import { GITHUB_URL } from "@/components/landing/content";
import { priceAt } from "@/components/landing/price";
import { SiteFrame } from "@/components/landing/site/site-frame";
import { pageJsonLd } from "@/lib/json-ld";
import { fetchLatestRelease } from "@/lib/latest-release";
import { pageMetadata } from "@/lib/page-metadata";
import { releaseFiles } from "@/lib/release-files";
import { sitePage } from "@/lib/site-pages";
import type { DoorPlatform } from "./platforms";
import { StageDoor } from "./stage-door";

const PAGE = sitePage("/download");

export const metadata = pageMetadata(PAGE);

const PLATFORMS: Omit<DoorPlatform, "files">[] = [
  { id: "windows", label: "Windows", requirement: "Windows 10 or later" },
  { id: "macos", label: "macOS", requirement: "macOS 11 or later" },
  { id: "linux", label: "Linux", requirement: "64-bit Intel or AMD" },
];

export default async function DownloadPage() {
  // Without a release the page still renders, with every door pointing at
  // GitHub.
  const release = await fetchLatestRelease();

  const files = releaseFiles(release);
  const platforms: DoorPlatform[] = PLATFORMS.map((platform) => ({
    ...platform,
    files: files.filter((file) => file.platform === platform.id),
  }));

  return (
    <SiteFrame cta={{ href: "/#pricing", label: `Buy for $${priceAt()}` }}>
      <JsonLd data={pageJsonLd(PAGE)} />
      <StageDoor
        githubUrl={GITHUB_URL}
        platforms={platforms}
        released={release?.published_at ?? ""}
        version={release?.tag_name ?? ""}
      />
    </SiteFrame>
  );
}
