import { DownloadButton } from "@repo/ui/download-button";
import { Check, X } from "lucide-react";
import type { ReactNode } from "react";
import { download as playDownload } from "@/lib/sounds";
import type { KitFile } from "./kit";

/** One file to download, as a small pill. */
export function Files({
  files,
  what,
}: {
  files: readonly KitFile[];
  what: string;
}) {
  return (
    <div className="bk-files">
      {files.map(([label, href]) => (
        <DownloadButton
          aria-label={`Download ${what} as ${label}`}
          className="bk-file"
          download
          href={href}
          key={href}
          onClick={playDownload}
          startedLabel={null}
        >
          {label}
        </DownloadButton>
      ))}
    </div>
  );
}

export function SectionHead({
  eyebrow,
  lead,
  title,
}: {
  eyebrow: string;
  lead: ReactNode;
  title: ReactNode;
}) {
  return (
    <div className="bk-head">
      <span className="bh-eyebrow">{eyebrow}</span>
      <h2 className="bh-display bh-h2">{title}</h2>
      <p className="bh-lead">{lead}</p>
    </div>
  );
}

export function Verdict({ ok }: { ok: boolean }) {
  const Icon = ok ? Check : X;
  return (
    <span className="bk-verdict" data-ok={ok ? "" : undefined}>
      <Icon aria-hidden="true" size={15} strokeWidth={3} />
    </span>
  );
}
