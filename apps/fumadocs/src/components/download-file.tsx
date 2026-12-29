import { DownloadButton } from "@repo/ui/download-button";
import type { ReactNode } from "react";

import { mainSiteUrl } from "@/lib/shared";

/** The download buttons of one system, side by side. */
export function Downloads({ children }: { children: ReactNode }) {
  return <div className="bs-downloads not-prose">{children}</div>;
}

/**
 * One file of the latest release. `file` is its lasting address on the
 * website (apps/web/src/lib/release-files.ts), which leads to the newest one.
 */
export function DownloadFile({
  children,
  file,
  main,
}: {
  children: ReactNode;
  file: string;
  /** The file most people want: the ink button. */
  main?: boolean;
}) {
  return (
    <DownloadButton
      className="bs-download"
      data-look={main ? "ink" : undefined}
      href={`${mainSiteUrl}/download/${file}`}
    >
      {children}
    </DownloadButton>
  );
}
