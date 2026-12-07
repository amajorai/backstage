import { env } from "@backstage/env/web";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import Dashboard, { type Ownership } from "./dashboard";
import { SettingsTab } from "./settings-tab";

export const metadata: Metadata = { title: "Your account" };

/**
 * Asks the account server whether this account owns Backstage. A failed
 * lookup is not "owns nothing": the card must not offer to sell Backstage to
 * someone whose purchase could not be read.
 */
async function lookUpOwnership(cookie: string | null): Promise<Ownership> {
  try {
    const response = await fetch(
      `${env.NEXT_PUBLIC_SERVER_URL}/api/polar/ownership`,
      {
        cache: "no-store",
        headers: cookie ? { cookie } : {},
        signal: AbortSignal.timeout(15_000),
      }
    );
    if (response.status === 403) {
      return "unverified";
    }
    if (!response.ok) {
      return "unavailable";
    }
    const body = (await response.json()) as { owns?: unknown };
    return body.owns === true ? "owned" : "none";
  } catch {
    return "unavailable";
  }
}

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

  const ownership = session.user.emailVerified
    ? await lookUpOwnership((await headers()).get("cookie"))
    : "unverified";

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
        <Dashboard ownership={ownership} />
        <SettingsTab />
      </div>
    </>
  );
}
