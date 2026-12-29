"use client";

import { X } from "lucide-react";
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
 * page dimmed and blurred. A click beside the card, Escape or the close button
 * closes it.
 *
 * Escape cannot work while the cursor is inside the form. The browser gives a
 * key press only to the page that has the focus, that page is on Polar's own
 * origin, and Polar passes on no keys: its embed sends "loaded", "close" (its
 * own close button or a click beside the card), "confirmed" and "success".
 * So our close button is always on screen and comes right before the form in
 * the tab order: Shift+Tab from the first field reaches it. Tab from the last
 * field reaches Polar's own close button, under ours.
 */
export function CheckoutDialog({
  onClose,
  opener,
  theme,
  url,
}: {
  /** Called once the dialog has faded out. Keep it stable between renders. */
  onClose: () => void;
  /** What opened the dialog. It gets the focus back in the end. */
  opener: HTMLElement;
  theme: CheckoutTheme;
  /** A Polar checkout link. */
  url: string;
}) {
  const [loaded, setLoaded] = useState(false);
  const [closing, setClosing] = useState(false);
  // Until Polar's page has arrived, a click on the empty frame must not take
  // the focus: Escape would stop working.
  const [arrived, setArrived] = useState(false);
  // While Polar takes the payment: closing then would lose the result.
  const [paying, setPaying] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);

  const close = useCallback(() => {
    if (!paying) {
      setClosing(true);
    }
  }, [paying]);

  // Only the dialog can have the focus while it is open. It starts on the
  // close button, not in the form, so Escape works until the visitor goes in.
  useEffect(() => {
    const behind = [...(rootRef.current?.parentElement?.children ?? [])].filter(
      (element): element is HTMLElement =>
        element instanceof HTMLElement &&
        element !== rootRef.current &&
        !element.inert
    );
    for (const element of behind) {
      element.inert = true;
    }
    closeRef.current?.focus();
    return () => {
      for (const element of behind) {
        element.inert = false;
      }
      opener.focus({ preventScroll: true });
    };
  }, [opener]);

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
          setArrived(true);
          // Polar's result page says "loaded" too, also when it gave up
          // waiting for the payment and never says "success".
          setPaying(false);
          break;
        case "close":
          close();
          break;
        case "confirmed":
          setPaying(true);
          break;
        case "success":
          setPaying(false);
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
      aria-label="Checkout"
      aria-modal="true"
      className="bh-checkout"
      data-closing={closing || undefined}
      data-theme={theme}
      ref={rootRef}
      role="dialog"
    >
      {/* For the pointer; keyboards and screen readers use the button below. */}
      <button
        aria-hidden="true"
        className="bh-checkout-veil"
        onClick={close}
        tabIndex={-1}
        type="button"
      />
      <div className="bh-checkout-box">
        <button
          aria-disabled={paying}
          aria-label="Close checkout"
          className="bh-btn bh-checkout-close"
          onClick={close}
          ref={closeRef}
          type="button"
        >
          <X aria-hidden="true" size={18} strokeWidth={2.2} />
          Close
        </button>
        {loaded ? null : <CheckoutSkeleton />}
        {/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: only listens for the frame to finish loading. */}
        <iframe
          allow={FRAME_ALLOW}
          className="bh-checkout-frame"
          inert={!arrived}
          onLoad={() => setArrived(true)}
          ref={frameRef}
          src={embedUrl(url, theme)}
          title="Checkout"
        />
      </div>
    </div>,
    host
  );
}
