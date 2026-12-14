"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { BUILD_ID } from "@/lib/build-id";
import { reportText } from "@/lib/error-report";
import { newErrorId, versionLabel } from "@/lib/tracing";
import "./error-reference.css";

/** The digest Next gave an error the server rendered, if any. */
function digestOf(error: unknown): string | null {
  return error instanceof Error &&
    "digest" in error &&
    typeof error.digest === "string" &&
    error.digest.length > 0
    ? error.digest
    : null;
}

/**
 * The error id of a screen: the digest of a server error (the same on the
 * server and in the browser), else a random id made in the browser after
 * the page starts, so the server's HTML and the browser's never differ.
 */
export function useErrorId(error?: unknown): string | null {
  const digest = digestOf(error);
  const [made, setMade] = useState<string | null>(null);
  useEffect(() => {
    if (!digest) {
      setMade(newErrorId());
    }
  }, [digest]);
  return digest ?? made;
}

/**
 * The error id and build of an error screen, with a Copy button that puts a
 * short report on the clipboard for the visitor to send.
 */
export function ErrorReference({ errorId }: { errorId: string | null }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    if (!errorId) {
      return;
    }
    try {
      await navigator.clipboard.writeText(reportText(errorId));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  // Until the browser has made an id, an empty row of the same height
  if (!errorId) {
    return <div aria-hidden="true" className="er-ref" />;
  }

  return (
    <div className="er-ref">
      <span>
        Error id <code className="er-chip">{errorId}</code>
      </span>
      <span>
        Version <code className="er-chip">{versionLabel(BUILD_ID)}</code>
      </span>
      <button
        className="bh-btn er-copy"
        data-size="sm"
        onClick={copy}
        type="button"
      >
        {copied ? (
          <Check aria-hidden="true" size={16} />
        ) : (
          <Copy aria-hidden="true" size={16} />
        )}
        {copied ? "Copied" : "Copy"}
      </button>
      <span aria-live="polite" className="er-sr">
        {copied ? "Error details copied" : ""}
      </span>
    </div>
  );
}
