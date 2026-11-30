"use client";

import { click as playClick } from "@/lib/sounds";
import { CHECKOUT_URL, PRICE } from "../content";

/** Opens the Polar checkout over the page. */
export function BuyButton() {
  return (
    <a
      className="bh-btn"
      data-look="cream"
      data-polar-checkout
      data-polar-checkout-theme="dark"
      href={CHECKOUT_URL}
      onClick={playClick}
    >
      Buy for ${PRICE}
    </a>
  );
}

/** Buy, and next to it the free way in. */
export function CtaRow({
  downloadLabel = "Download free",
  onDownload,
}: {
  downloadLabel?: string;
  onDownload: () => void;
}) {
  return (
    <div className="bh-cta-row">
      <BuyButton />
      <button
        className="bh-btn"
        data-look="line"
        onClick={onDownload}
        type="button"
      >
        {downloadLabel}
      </button>
    </div>
  );
}
