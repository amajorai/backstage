import { JsonLd } from "@/components/json-ld";
import LandingPage from "@/components/landing";
import { homeJsonLd } from "@/lib/json-ld";
import { fetchLatestRelease, releaseVersion } from "@/lib/latest-release";
import { homeMetadata } from "@/lib/page-metadata";

// Rebuild the page every 5 minutes, so the HTML follows the launch price end
// within minutes; the client flips at the exact second (PriceProvider).
export const revalidate = 300;

export const metadata = homeMetadata();

export default async function Home() {
  // Structured data built per render, so the offer follows the launch price
  // and its end date, and the version follows the latest release.
  const release = await fetchLatestRelease();
  return (
    <>
      <JsonLd data={homeJsonLd(Date.now(), releaseVersion(release))} />
      <LandingPage />
    </>
  );
}
