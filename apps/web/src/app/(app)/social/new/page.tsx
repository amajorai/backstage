import type { Metadata } from "next";
import Link from "next/link";
import { Composer } from "../composer";
import { SocialGate } from "../gate";
import { SocialHead } from "../head";

export const metadata: Metadata = { title: "New social post" };

export default function NewPostPage() {
  return (
    <SocialGate>
      {({ accounts }) => (
        <>
          <SocialHead
            current="new"
            title={
              <>
                Write once, <em>post everywhere.</em>
              </>
            }
          >
            Backstage posts it from its server at the time you choose.
          </SocialHead>
          <div className="bh-wrap so-room">
            {accounts.length > 0 ? (
              <Composer accounts={accounts} />
            ) : (
              <section className="ac-card">
                <h2 className="bh-display bh-h3">Link an account first.</h2>
                <p className="ac-card-body">
                  Backstage needs to know where your posts should go.
                </p>
                <div className="bh-cta-row">
                  <Link
                    className="bh-btn"
                    data-look="ink"
                    href="/social/accounts"
                  >
                    Link an account
                  </Link>
                </div>
              </section>
            )}
          </div>
        </>
      )}
    </SocialGate>
  );
}
