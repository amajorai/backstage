"use client";

import { usePull } from "@repo/ui/hooks/use-touch";
import { RotateCw } from "lucide-react";
import { useState } from "react";
import { click as playClick } from "@/lib/sounds";

/**
 * Reads the posts again: by the button, or on a phone by pulling the page
 * down from its top. The mark that comes down with the pull is only seen.
 */
export function Reload({ onReload }: { onReload: () => Promise<void> }) {
  const { busy: pulled, pull } = usePull(onReload);
  const [pressed, setPressed] = useState(false);
  const busy = pressed || pulled;

  async function press() {
    playClick();
    setPressed(true);
    await onReload();
    setPressed(false);
  }

  return (
    <>
      <button
        aria-label="Reload posts"
        className="bh-btn so-turn so-reload"
        data-busy={busy ? "" : undefined}
        disabled={busy}
        onClick={press}
        type="button"
      >
        <RotateCw aria-hidden="true" size={18} />
      </button>
      <span
        aria-hidden="true"
        className="so-pull"
        data-busy={pulled ? "" : undefined}
        style={
          pulled
            ? undefined
            : {
                opacity: pull,
                rotate: `${pull * 270}deg`,
                translate: `-50% ${(pull - 1) * 64}px`,
              }
        }
      >
        <RotateCw size={20} />
      </span>
    </>
  );
}
