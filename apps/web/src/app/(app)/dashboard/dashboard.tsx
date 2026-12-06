"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { PRICE } from "@/components/landing/content";
import { authClient } from "@/lib/auth-client";
import { click as playClick } from "@/lib/sounds";

/** The parts of Polar's customer state this card reads. */
interface CustomerState {
  activeSubscriptions?: readonly unknown[];
  grantedBenefits?: readonly unknown[];
}

/**
 * The ticket card: whether this account owns Backstage, the way to its
 * receipts and license key, and signing out.
 */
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

export default function Dashboard({
  customerState,
  lookup,
}: {
  customerState: CustomerState | null | undefined;
  /** "ok" when Polar answered; otherwise why it did not. */
  lookup: "ok" | keyof typeof LOOKUP_FAILED;
}) {
  const router = useRouter();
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
  if (lookup !== "ok") {
    return (
      <section className="ac-card ac-ticket-card">
        <span className="bh-sign ac-card-kicker">Your ticket</span>
        <h2 className="bh-display bh-h3">{LOOKUP_FAILED[lookup].title}</h2>
        <p className="ac-card-body">{LOOKUP_FAILED[lookup].body}</p>
        <div className="bh-cta-row">{signOut}</div>
      </section>
    );
  }
  // A one-time purchase grants benefits (the license key) rather than a
  // subscription, so either one means the account owns Backstage.
  const owns =
    (customerState?.activeSubscriptions?.length ?? 0) > 0 ||
    (customerState?.grantedBenefits?.length ?? 0) > 0;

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
          : `Pay $${PRICE} once and Backstage is yours for good, with a year of updates.`}
      </p>
      <div className="bh-cta-row">
        {owns ? (
          <button
            className="bh-btn"
            data-look="velvet"
            onClick={async () => {
              playClick();
              await authClient.customer.portal();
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
            Buy for ${PRICE}
          </Link>
        )}
        {signOut}
      </div>
    </section>
  );
}
