"use client";
import { authClient } from "@/lib/auth-client";
import * as sounds from "@/lib/sounds";

export default function Dashboard({
  customerState,
  session,
}: {
  customerState: ReturnType<typeof authClient.customer.state>;
  session: typeof authClient.$Infer.Session;
}) {
  const hasProSubscription = customerState?.activeSubscriptions?.length! > 0;

  return (
    <div className="db-pass" data-pro={hasProSubscription ? "" : undefined}>
      <span aria-hidden="true" className="bs-ticket-foil" />
      <div className="db-pass-body">
        <span className="bs-label db-pass-kicker">Your pass</span>
        <p className="bs-display db-pass-plan">
          {hasProSubscription ? "Pro" : "Free"}
        </p>
        <p className="db-pass-note">
          {hasProSubscription
            ? "Your plan is active. Change or cancel it in the Polar portal."
            : "You are on the free plan. Upgrade when you are ready."}
        </p>
      </div>
      <div className="db-pass-stub">
        <span className="bs-label bs-admit">Admit one</span>
        {hasProSubscription ? (
          <button
            className="bs-btn bs-btn-primary"
            onClick={async () => {
              sounds.click();
              await authClient.customer.portal();
            }}
            type="button"
          >
            Manage subscription
          </button>
        ) : (
          <button
            className="bs-btn bs-btn-primary"
            onClick={async () => {
              sounds.click();
              await authClient.checkout({ slug: "pro" });
            }}
            type="button"
          >
            Upgrade to Pro
          </button>
        )}
      </div>
    </div>
  );
}
