"use client";

import { toast } from "@yusufceng1z/ding-react";
import Link from "next/link";
import { priceAnchor } from "@/components/landing/price";
import { usePrice } from "@/components/landing/price-provider";
import { VerifyEmailCard } from "@/components/verify-email-card";
import { authClient } from "@/lib/auth-client";
import { SERVER_URL } from "@/lib/server-url";
import { leaveAccount } from "@/lib/sign-out";
import { click as playClick } from "@/lib/sounds";

/**
 * What the account server said about this account and Backstage: it owns it,
 * it does not, its email is not verified yet, or the lookup failed.
 */
export type Ownership = "owned" | "none" | "unverified" | "unavailable";

/** Opens the Polar customer portal of the signed-in, verified account. */
async function openPortal() {
  try {
    const response = await fetch(`${SERVER_URL}/api/polar/customer-session`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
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
  toast.error("We could not open your receipts. Try again in a little while.");
}

/**
 * The ticket card: whether this account owns Backstage, the way to its
 * receipts and license key, and signing out.
 */
export default function Dashboard({
  email,
  ownership,
  spentLink = false,
}: {
  email: string;
  ownership: Ownership;
  /** The visitor came from a verification link that no longer works. */
  spentLink?: boolean;
}) {
  const { launch, price } = usePrice();
  const signOut = (
    <button
      className="bh-btn"
      data-look="quiet"
      onClick={() => {
        playClick();
        leaveAccount(
          (callbacks) => authClient.signOut({ fetchOptions: callbacks }),
          () => toast.error("We could not sign you out. Try again in a moment.")
        );
      }}
      type="button"
    >
      Sign out
    </button>
  );
  if (ownership === "unverified") {
    return (
      <VerifyEmailCard email={email} spent={spentLink}>
        {signOut}
      </VerifyEmailCard>
    );
  }
  if (ownership === "unavailable") {
    return (
      <section className="ac-card ac-ticket-card">
        <span className="bh-sign ac-card-kicker">Your ticket</span>
        <h2 className="bh-display bh-h3">We could not check your ticket.</h2>
        <p className="ac-card-body">
          Your purchases could not be read just now. They are safe with our
          payment provider. Try again in a little while.
        </p>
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
          ? "Your receipts and license key are in your Polar portal. Paste the key into the app, on up to 5 of your own devices."
          : `Pay ${priceAnchor(launch)}, once, and Backstage is yours for good, with a year of updates.`}
      </p>
      {owns ? null : (
        <p className="ac-card-body">
          Paid already? A purchase shows under the email address you paid with,
          and this account is {email}. Sign in with the address on your receipt.
        </p>
      )}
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
