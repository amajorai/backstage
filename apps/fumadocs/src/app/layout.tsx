import { RootProvider } from "fumadocs-ui/provider/next";
import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Instrument_Sans } from "next/font/google";

import { DocsSearchDialog } from "@/components/search-dialog";
import { appDescription, appName, siteUrl } from "@/lib/shared";

import "./global.css";

// The website's two faces (apps/web/src/components/landing/fonts.ts):
// Bricolage Grotesque for headings, Instrument Sans for text.
const display = Bricolage_Grotesque({
  axes: ["opsz", "wdth"],
  display: "swap",
  subsets: ["latin"],
  variable: "--font-bs-display",
});
const body = Instrument_Sans({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-bs-body",
});

export const metadata: Metadata = {
  applicationName: appName,
  description: appDescription,
  icons: {
    apple: "/apple-icon.png",
    icon: [
      { type: "image/svg+xml", url: "/favicon.svg" },
      { sizes: "96x96", type: "image/png", url: "/favicon-96x96.png" },
    ],
  },
  metadataBase: new URL(siteUrl),
  // A fallback card for any page without its own, such as a 404.
  openGraph: {
    images: [{ height: 630, url: "/og/docs/image.png", width: 1200 }],
    locale: "en_US",
    siteName: `${appName} Docs`,
    type: "website",
  },
  title: {
    default: "Backstage Docs",
    template: "%s | Backstage Docs",
  },
  twitter: {
    card: "summary_large_image",
    images: ["/og/docs/image.png"],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { color: "#fdfcfa", media: "(prefers-color-scheme: light)" },
    { color: "#0d0d0e", media: "(prefers-color-scheme: dark)" },
  ],
};

export default function Layout({ children }: LayoutProps<"/">) {
  return (
    <html
      className={`${display.variable} ${body.variable}`}
      lang="en"
      suppressHydrationWarning
    >
      <head>
        {/* Page views go to our own Plausible (data.amajor.ai): no cookies, live site only. */}
        {process.env.NODE_ENV === "production" && (
          <script
            data-domain="docs-backstage.amajor.ai"
            defer
            src="https://data.amajor.ai/js/script.outbound-links.js"
          />
        )}
      </head>
      <body className="flex min-h-screen flex-col">
        <RootProvider search={{ SearchDialog: DocsSearchDialog }}>
          {children}
        </RootProvider>
      </body>
    </html>
  );
}
