"use client";

import { ArrowDownToLine } from "lucide-react";
import { type MouseEvent, useCallback, useState } from "react";
import { click as playClick } from "@/lib/sounds";
import { useOnDemand } from "@/lib/use-on-demand";
import { CHECKOUT_URL } from "../content";
import { usePrice } from "../price-provider";
import { type SiteTheme, siteTheme } from "../site/site-theme";

const loadCheckoutDialog = () =>
  import("../site/checkout-dialog").then((m) => m.CheckoutDialog);

/** Opens the Polar checkout over the page. Grey unless it is the main act. */
export function BuyButton({ main }: { main?: boolean }) {
  const { price } = usePrice();
  // Set while the checkout is open: the link that opened it, and the theme
  // the site showed then.
  const [checkout, setCheckout] = useState<{
    opener: HTMLElement;
    theme: SiteTheme;
  } | null>(null);
  // Most visits never open it, so its code comes after the page.
  const [CheckoutDialog, loadDialog] = useOnDemand(loadCheckoutDialog, true);
  const close = useCallback(() => setCheckout(null), []);

  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    playClick();
    // A click with a key held opens Polar's own page, as any link would.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    const opener = event.currentTarget;
    setCheckout({ opener, theme: siteTheme(opener) });
    if (!CheckoutDialog) {
      loadDialog().catch(() => {
        // Without the dialog the link works as links do.
        setCheckout(null);
        window.location.assign(CHECKOUT_URL);
      });
    }
  };

  return (
    <>
      <a
        className="bh-btn"
        data-look={main ? "ink" : undefined}
        href={CHECKOUT_URL}
        // Capture, so the page's visitor counter (Plausible) sees a click that
        // is already handled. It follows every other outside link by itself.
        onClickCapture={open}
      >
        Buy for ${price}
      </a>
      {checkout && CheckoutDialog ? (
        <CheckoutDialog
          onClose={close}
          opener={checkout.opener}
          theme={checkout.theme}
          url={CHECKOUT_URL}
        />
      ) : null}
    </>
  );
}

/** The free download first, and the purchase beside it. */
export function CtaRow({
  downloadLabel = "Download free",
  onDownload,
}: {
  downloadLabel?: string;
  onDownload: () => void;
}) {
  return (
    <div className="bh-cta-row">
      <button
        className="bh-btn"
        data-look="ink"
        onClick={onDownload}
        type="button"
      >
        <ArrowDownToLine aria-hidden="true" size={18} strokeWidth={2.2} />
        {downloadLabel}
      </button>
      <BuyButton />
    </div>
  );
}
