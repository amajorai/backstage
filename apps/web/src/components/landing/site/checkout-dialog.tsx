"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SkeletonBox } from "@/components/skeleton";
import { dialogClose as playDialogClose } from "@/lib/sounds";
import { successPath } from "./checkout-redirect";
import "./checkout-dialog.css";

export type CheckoutTheme = "dark" | "light";

// Polar's checkout page talks to the page around it with window messages.
const POLAR_ORIGINS = ["https://polar.sh", "https://sandbox.polar.sh"];
const POLAR_MESSAGE = "POLAR_CHECKOUT";
const FRAME_ALLOW = `payment 'self' ${POLAR_ORIGINS.join(" ")}; publickey-credentials-get 'self' ${POLAR_ORIGINS.join(" ")};`;
// As long as the fade out in checkout-dialog.css.
const CLOSE_MS = 150;
// Polar fades its form in after it says it has loaded. The loading shape
// stays under it until then, so nothing flashes empty.
const FORM_FADE_MS = 700;
const SCROLL_LOCK = "bh-checkout-open";

interface PolarMessage {
  event?: "close" | "confirmed" | "loaded" | "success";
  redirect?: boolean;
  successURL?: string;
  type?: string;
}

/** The theme the site shows right now: the light switch, else the system. */
export function siteTheme(from: Element): CheckoutTheme {
  const chosen = from.closest<HTMLElement>(".bh")?.dataset.theme;
  if (chosen === "light" || chosen === "dark") {
    return chosen;
  }
  return window.matchMedia("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark";
}

function embedUrl(url: string, theme: CheckoutTheme): string {
  const embed = new URL(url);
  embed.searchParams.set("embed", "true");
  embed.searchParams.set("embed_origin", window.location.origin);
  embed.searchParams.set("theme", theme);
  return embed.toString();
}

/** The shape of Polar's form, shown until the form itself has loaded. */
function CheckoutSkeleton() {
  return (
    <output aria-label="Loading checkout" className="bh-checkout-loading">
      <div className="bh-checkout-card">
        <div className="bh-checkout-field">
          <SkeletonBox height={14} width={44} />
          <SkeletonBox height={40} radius={12} width="100%" />
        </div>
        <div className="bh-checkout-field">
          <SkeletonBox height={14} width={96} />
          <SkeletonBox height={44} radius={12} width="100%" />
          <div className="bh-checkout-pair">
            <SkeletonBox height={44} radius={12} width="100%" />
            <SkeletonBox height={44} radius={12} width="100%" />
          </div>
        </div>
        <div className="bh-checkout-field">
          <SkeletonBox height={14} width={120} />
          <SkeletonBox height={40} radius={12} width="100%" />
        </div>
        <div className="bh-checkout-field">
          <SkeletonBox height={14} width={104} />
          <SkeletonBox height={40} radius={12} width="100%" />
        </div>
        <div className="bh-checkout-sums">
          <SkeletonBox height={14} width="100%" />
          <SkeletonBox height={14} width="100%" />
          <SkeletonBox height={14} width="100%" />
        </div>
        <SkeletonBox height={48} radius={999} width="100%" />
      </div>
    </output>
  );
}

/**
 * Polar's checkout as a dialog: its form in a see-through frame, over the
 * page dimmed and blurred. Polar draws the card and the close button inside
 * the frame; a click beside the card closes it.
 */
export function CheckoutDialog({
  onClose,
  theme,
  url,
}: {
  /** Called once the dialog has faded out. Keep it stable between renders. */
  onClose: () => void;
  theme: CheckoutTheme;
  /** A Polar checkout link. */
  url: string;
}) {
  const [loaded, setLoaded] = useState(false);
  const [closing, setClosing] = useState(false);
  const frameRef = useRef<HTMLIFrameElement>(null);
  // Set while Polar takes the payment: closing then would lose the result.
  const payingRef = useRef(false);

  const close = useCallback(() => {
    if (!payingRef.current) {
      setClosing(true);
    }
  }, []);

  useEffect(() => {
    if (!closing) {
      return;
    }
    playDialogClose();
    const id = window.setTimeout(onClose, CLOSE_MS);
    return () => window.clearTimeout(id);
  }, [closing, onClose]);

  useEffect(() => {
    let fadeId = 0;
    const onMessage = (message: MessageEvent<PolarMessage | null>) => {
      const { data, origin, source } = message;
      const fromFrame =
        POLAR_ORIGINS.includes(origin) &&
        source === frameRef.current?.contentWindow;
      if (!fromFrame || data?.type !== POLAR_MESSAGE) {
        return;
      }
      switch (data.event) {
        case "loaded":
          window.clearTimeout(fadeId);
          fadeId = window.setTimeout(() => setLoaded(true), FORM_FADE_MS);
          frameRef.current?.focus();
          break;
        case "close":
          close();
          break;
        case "confirmed":
          payingRef.current = true;
          break;
        case "success":
          payingRef.current = false;
          if (data.redirect) {
            window.location.assign(successPath(data.successURL));
          }
          break;
        default:
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close();
      }
    };
    window.addEventListener("message", onMessage);
    window.addEventListener("keydown", onKey);
    document.body.classList.add(SCROLL_LOCK);
    return () => {
      window.clearTimeout(fadeId);
      window.removeEventListener("message", onMessage);
      window.removeEventListener("keydown", onKey);
      document.body.classList.remove(SCROLL_LOCK);
    };
  }, [close]);

  // Inside the site's root, so the site's colours and fonts reach it.
  const host = document.querySelector(".bh") ?? document.body;

  return createPortal(
    <div
      className="bh-checkout"
      data-closing={closing || undefined}
      data-theme={theme}
    >
      <button
        aria-label="Close checkout"
        className="bh-checkout-veil"
        onClick={close}
        tabIndex={-1}
        type="button"
      />
      <div className="bh-checkout-box">
        {loaded ? null : <CheckoutSkeleton />}
        <iframe
          allow={FRAME_ALLOW}
          className="bh-checkout-frame"
          ref={frameRef}
          src={embedUrl(url, theme)}
          title="Checkout"
        />
      </div>
    </div>,
    host
  );
}
