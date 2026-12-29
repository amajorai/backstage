import type { Metadata } from "next";
import { SocialGate } from "./gate";
import { SocialHead } from "./head";
import { Posts } from "./posts";

export const metadata: Metadata = { title: "Social posts" };

/** Every scheduled, posted and failed post, as a list or a calendar. */
export default function SocialPage() {
  return (
    <SocialGate>
      {(setup) => (
        <>
          <SocialHead
            current="posts"
            title={
              <>
                Your posts, <em>on time.</em>
              </>
            }
          >
            Backstage posts them from its server, also when your computer is
            off.
          </SocialHead>
          <Posts linked={setup.accounts.length > 0} />
        </>
      )}
    </SocialGate>
  );
}
