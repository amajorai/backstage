"use client";

import { env } from "@backstage/env/web";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { sileo } from "sileo";
import { priceAnchor } from "@/components/landing/price";
import { usePrice } from "@/components/landing/price-provider";
import { authClient } from "@/lib/auth-client";
import { click as playClick } from "@/lib/sounds";

/**
 * What the account server said about this account and Backstage: it owns it,
 * it does not, its email is not verified yet, or the lookup failed.
 */
export type Ownership = "owned" | "none" | "unverified" | "unavailable";

/** Why the purchase lookup gave no answer, and what the account can do. */
const LOOKUP_FAILED = {
  unverified: {
    title: "Check your inbox first.",
    body: "We sent a link to your email when you made this account. Open it to confirm the address, then come back here to see your ticket.",
  },
  unavailable: {
    title: "We could not check your ticket.",
    body: "Your purchases could not be read just now. They are safe with our payment provider. Try again in a little while.",
  },
} as const;

/** Opens the Polar customer portal of the signed-in, verified account. */
async function openPortal() {
  try {
    const response = await fetch(
      `${env.NEXT_PUBLIC_SERVER_URL}/api/polar/customer-session`,
      {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      }
    );
    const body = response.ok
      ? ((await response.json()) as { customerPortalUrl?: unknown })
      : null;
    if (typeof body?.customerPortalUrl === "string") {
      window.location.assign(body.customerPortalUrl);
      return;
    }
  } catch {
    // Falls through to the message below.
  }
  sileo.error({
    title: "We could not open your receipts. Try again in a little while.",
  });
}

/**
 * The ticket card: whether this account owns Backstage, the way to its
 * receipts and license key, and signing out.
 */
export default function Dashboard({ ownership }: { ownership: Ownership }) {
  const router = useRouter();
  const { launch, price } = usePrice();
  const signOut = (
    <button
      className="bh-btn"
      data-look="quiet"
      onClick={() => {
        playClick();
        authClient.signOut({
          fetchOptions: { onSuccess: () => router.push("/") },
        });
      }}
      type="button"
    >
      Sign out
    </button>
  );
  if (ownership === "unverified" || ownership === "unavailable") {
    return (
      <section className="ac-card ac-ticket-card">
        <span className="bh-sign ac-card-kicker">Your ticket</span>
        <h2 className="bh-display bh-h3">{LOOKUP_FAILED[ownership].title}</h2>
        <p className="ac-card-body">{LOOKUP_FAILED[ownership].body}</p>
        <div className="bh-cta-row">{signOut}</div>
      </section>
    );
  }
  const owns = ownership === "owned";

  return (
    <section
      className="ac-card ac-ticket-card"
      data-owned={owns ? "" : undefined}
    >
      <span className="bh-sign ac-card-kicker">Your ticket</span>
      <h2 className="bh-display bh-h3">
        {owns ? "Backstage, yours for good." : "No ticket yet."}
      </h2>
      <p className="ac-card-body">
        {owns
          ? "Your receipts and license key are in your Polar portal. Paste the key into the app, on every computer you personally use."
          : `Pay ${priceAnchor(launch)}, once, and Backstage is yours for good, with a year of updates.`}
      </p>
      <div className="bh-cta-row">
        {owns ? (
          <button
            className="bh-btn"
            data-look="velvet"
            onClick={() => {
              playClick();
              openPortal();
            }}
            type="button"
          >
            Receipts and license key
          </button>
        ) : (
          <Link
            className="bh-btn"
            data-look="velvet"
            href="/#pricing"
            onClick={playClick}
          >
            Buy for ${price}
          </Link>
        )}
        {signOut}
      </div>
    </section>
  );
}
