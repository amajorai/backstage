import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { authClient } from "@/lib/auth-client";
import { lookUpSocial } from "@/lib/social/server";
import type { SocialSetup } from "@/lib/social/types";
import { SocialHead } from "./head";

const SHUT = {
  unavailable: {
    body: "Your posts could not be read just now. What you scheduled still goes out on time. Try again in a little while.",
    title: "We could not open this page.",
  },
  unverified: {
    body: "We sent a link to your email when you made your Backstage account. Open it to confirm the address, then come back here. Your account page can send a new link.",
    title: "Check your inbox first.",
  },
} as const;

/** A page about social posts that cannot open now, and why. */
export function SocialShut({ reason }: { reason: keyof typeof SHUT }) {
  return (
    <>
      <SocialHead title="Social posts.">
        Write once, and Backstage posts it at the time you choose.
      </SocialHead>
      <div className="bh-wrap so-room">
        <section className="ac-card">
          <h2 className="bh-display bh-h3">{SHUT[reason].title}</h2>
          <p className="ac-card-body">{SHUT[reason].body}</p>
          {reason === "unverified" ? (
            <div className="bh-cta-row">
              <Link
                className="bh-btn"
                data-look="ink"
                data-size="sm"
                href="/dashboard"
              >
                Go to your account
              </Link>
            </div>
          ) : null}
        </section>
      </div>
    </>
  );
}

/**
 * Opens a page about social posts for whoever is signed in. When nobody set
 * the feature up on the account server, the page does not exist.
 */
export async function SocialGate({
  children,
}: {
  children: (setup: SocialSetup) => ReactNode | Promise<ReactNode>;
}) {
  const session = await authClient.getSession({
    fetchOptions: { headers: await headers(), throw: true },
  });
  if (!session?.user) {
    redirect("/login");
  }
  const setup = await lookUpSocial();
  if (setup === "off") {
    notFound();
  }
  if (typeof setup === "string") {
    return <SocialShut reason={setup} />;
  }
  return await children(setup);
}
