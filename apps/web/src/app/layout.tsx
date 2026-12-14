import type { Metadata, Viewport } from "next";

import { Geist, Geist_Mono, Inter } from "next/font/google";
import {
  SEO_DESCRIPTION,
  SEO_KEYWORDS,
  SEO_TITLE,
  SITE_NAME,
  SITE_URL,
  X_HANDLE,
} from "@/components/landing/content";

import { ErrorCapture } from "@/components/error-capture";
import { isLaunchPrice } from "@/components/landing/price";
import { PriceProvider } from "@/components/landing/price-provider";
import "../index.css";

// Every page sets its text in the site's own faces (landing/fonts.ts). These
// three only reach the shared UI kit, such as the download dialog, so they
// load when used instead of being preloaded on every page.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  preload: false,
});

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  preload: false,
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  preload: false,
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: SEO_TITLE,
    template: `%s | ${SITE_NAME}`,
  },
  description: SEO_DESCRIPTION,
  keywords: SEO_KEYWORDS,
  applicationName: SITE_NAME,
  authors: [{ name: "A Major", url: "https://amajor.ai" }],
  creator: "A Major",
  publisher: "A Major",
  category: "multimedia",
  formatDetection: { telephone: false, email: false, address: false },
  // Each public page sets its own canonical address and share card
  // (lib/page-metadata.ts), so no page inherits the home page's. These
  // defaults reach only pages without them, such as a 404.
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: SEO_TITLE,
    description: SEO_DESCRIPTION,
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    site: X_HANDLE,
    creator: X_HANDLE,
    title: SEO_TITLE,
    description: SEO_DESCRIPTION,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#120c0d" },
    { media: "(prefers-color-scheme: light)", color: "#f4ead8" },
  ],
};

/**
 * Visitor counts with our self-hosted Plausible: cookieless, no personal data.
 * Only in the live site's build on Vercel, so local runs, preview deploys and
 * any app shell built from this folder never load it.
 */
const PLAUSIBLE = process.env.VERCEL_ENV === "production";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      className={`dark ${inter.variable}`}
      lang="en"
      suppressHydrationWarning
    >
      {/* biome-ignore lint/style/noHeadElement: the App Router root layout owns <head>; this rule is for the pages router */}
      <head>
        {PLAUSIBLE ? (
          <script
            data-domain="backstage.amajor.ai"
            defer
            src="https://data.amajor.ai/js/script.outbound-links.js"
          />
        ) : null}
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} font-sans antialiased`}
      >
        <ErrorCapture />
        <PriceProvider serverLaunch={isLaunchPrice()}>{children}</PriceProvider>
      </body>
    </html>
  );
}
