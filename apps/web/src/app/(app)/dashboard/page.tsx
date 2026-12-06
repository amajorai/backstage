import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import Dashboard from "./dashboard";
import { SettingsTab } from "./settings-tab";

export const metadata: Metadata = { title: "Your account" };

export default async function DashboardPage() {
  const session = await authClient.getSession({
    fetchOptions: {
      headers: await headers(),
      throw: true,
    },
  });

  if (!session?.user) {
    redirect("/login");
  }

  const { data: customerState, error: stateError } =
    await authClient.customer.state({
      fetchOptions: {
        headers: await headers(),
      },
    });
  // A failed lookup is not "owns nothing": the card must not offer to sell
  // Backstage to someone whose purchase could not be read.
  let lookup: "ok" | "unverified" | "unavailable" = "ok";
  if (stateError) {
    lookup = session.user.emailVerified ? "unavailable" : "unverified";
  }

  const firstName = session.user.name.split(" ")[0] || session.user.name;

  return (
    <>
      <section className="ac-room-head bh-velvet bh-on-velvet">
        <div className="bh-wrap">
          <span className="bh-eyebrow">Your dressing room</span>
          <h1 className="bh-display ac-title">
            Hello, <em>{firstName}.</em>
          </h1>
          <p className="ac-room-email">{session.user.email}</p>
        </div>
      </section>
      <div className="bh-wrap ac-room">
        <Dashboard customerState={customerState} lookup={lookup} />
        <SettingsTab />
      </div>
    </>
  );
}
