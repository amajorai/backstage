import type { Metadata } from "next";
import { SiteFrame } from "@/components/landing/site/site-frame";
import Providers from "@/components/providers";
import "./account.css";

// Account pages (login, password reset, dashboard, checkout success) stay out of search.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/** The account pages wear the same frame as the rest of the site. */
export default function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <Providers>
      <SiteFrame cta={{ href: "/download", label: "Download" }}>
        {children}
      </SiteFrame>
    </Providers>
  );
}
