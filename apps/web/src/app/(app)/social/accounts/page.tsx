import { isNetwork, NETWORK_NAMES } from "@backstage/social/networks";
import type { Metadata } from "next";
import { SocialGate } from "../gate";
import { SocialHead } from "../head";
import { Accounts, type Outcome } from "./accounts";

export const metadata: Metadata = { title: "Social accounts" };

/** How a sign-in at a network ended, as the account server put it here. */
function readOutcome(
  query: Record<string, string | string[] | undefined>
): Outcome | null {
  if (isNetwork(query.linked)) {
    return {
      good: true,
      words: `Your ${NETWORK_NAMES[query.linked]} account is linked.`,
    };
  }
  if (isNetwork(query.failed)) {
    return {
      good: false,
      words: `${NETWORK_NAMES[query.failed]} did not link your account. Try it again.`,
    };
  }
  return null;
}

export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const outcome = readOutcome(await searchParams);
  return (
    <SocialGate>
      {(setup) => (
        <>
          <SocialHead
            current="accounts"
            title={
              <>
                Your accounts, <em>linked.</em>
              </>
            }
          >
            Backstage posts to these accounts, and only what you schedule.
          </SocialHead>
          <Accounts outcome={outcome} setup={setup} />
        </>
      )}
    </SocialGate>
  );
}
