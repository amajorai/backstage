import type { Metadata } from "next";
import { SiteFrame } from "@/components/landing/site/site-frame";
import Providers from "@/components/providers";
import { TauriInit } from "@/components/tauri-init";
import { WindowControls } from "@/components/window-controls";
import "./account.css";

// Account pages (login, dashboard, checkout success) stay out of search.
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
      <TauriInit />
      <div className="ac-window-controls">
        <WindowControls />
      </div>
      <SiteFrame cta={{ href: "/download", label: "Download" }}>
        {children}
      </SiteFrame>
    </Providers>
  );
}
