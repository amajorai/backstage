import LandingPage from "@/components/landing";
import {
  FAQ_ITEMS,
  FEATURES,
  GITHUB_URL,
  SEO_DESCRIPTION,
  SITE_NAME,
  SITE_URL,
} from "@/components/landing/content";
import {
  isLaunchPrice,
  LAUNCH_ENDS_ISO,
  priceAt,
} from "@/components/landing/price";

// Rebuild the page every 5 minutes, so the HTML follows the launch price end
// within minutes; the client flips at the exact second (PriceProvider).
export const revalidate = 300;

const ORG_ID = "https://amajor.ai/#organization";
const LESS_THAN_RE = /</g;

// Structured data for search engines and AI answer engines. Built per render,
// so the offer follows the launch price and its end date.
const buildJsonLd = (now: number) => ({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": ORG_ID,
      name: "A Major",
      url: "https://amajor.ai",
      email: "hello@amajor.ai",
      sameAs: ["https://twitter.com/amajor_ai", "https://github.com/amajorai"],
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: SITE_NAME,
      publisher: { "@id": ORG_ID },
      inLanguage: "en",
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE_URL}/#app`,
      name: SITE_NAME,
      url: SITE_URL,
      description: SEO_DESCRIPTION,
      applicationCategory: "MultimediaApplication",
      applicationSubCategory: "Screen recorder, video editor, image editor",
      operatingSystem: "Windows 10+, macOS 11+, Linux",
      downloadUrl: `${SITE_URL}/download`,
      installUrl: `${SITE_URL}/download`,
      image: `${SITE_URL}/opengraph-image.jpg`,
      featureList: FEATURES,
      license: "https://www.gnu.org/licenses/agpl-3.0.html",
      isAccessibleForFree: true,
      publisher: { "@id": ORG_ID },
      sameAs: [GITHUB_URL],
      offers: [
        {
          "@type": "Offer",
          name: "Free download",
          price: "0",
          priceCurrency: "USD",
          url: `${SITE_URL}/download`,
        },
        {
          "@type": "Offer",
          name: "Backstage Lifetime",
          price: String(priceAt(now)),
          priceCurrency: "USD",
          ...(isLaunchPrice(now) ? { priceValidUntil: LAUNCH_ENDS_ISO } : {}),
          url: `${SITE_URL}/#pricing`,
          availability: "https://schema.org/InStock",
        },
      ],
    },
    {
      "@type": "FAQPage",
      "@id": `${SITE_URL}/#faq`,
      mainEntity: FAQ_ITEMS.map((item) => ({
        "@type": "Question",
        name: item.q,
        acceptedAnswer: { "@type": "Answer", text: item.a },
      })),
    },
  ],
});

export default function Home() {
  const jsonLd = buildJsonLd(Date.now());
  return (
    <>
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: static JSON-LD built from our own constants
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(LESS_THAN_RE, "\\u003c"),
        }}
        type="application/ld+json"
      />
      <LandingPage />
    </>
  );
}
