"use client";

import { ArrowDownToLine } from "lucide-react";
import { click as playClick } from "@/lib/sounds";
import { CHECKOUT_URL } from "../content";
import { usePrice } from "../price-provider";

/** Opens the Polar checkout over the page. Grey unless it is the main act. */
export function BuyButton({ main }: { main?: boolean }) {
  const { price } = usePrice();
  return (
    <a
      className="bh-btn"
      data-look={main ? "ink" : undefined}
      data-polar-checkout
      data-polar-checkout-theme="dark"
      href={CHECKOUT_URL}
      onClick={playClick}
    >
      Buy for ${price}
    </a>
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
