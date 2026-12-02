import type { Metadata } from "next";
import { AppStage } from "@/components/app-stage";
import Providers from "@/components/providers";
import { TauriInit } from "@/components/tauri-init";

// Account pages (login, dashboard, checkout success) stay out of search.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <Providers>
      <TauriInit />
      <AppStage>{children}</AppStage>
    </Providers>
  );
}
