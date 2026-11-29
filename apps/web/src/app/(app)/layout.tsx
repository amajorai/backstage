import type { Metadata } from "next";
import Header from "@/components/header";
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
      <div className="grid h-svh grid-rows-[auto_1fr]">
        <Header />
        {children}
      </div>
    </Providers>
  );
}
