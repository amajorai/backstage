import { isNetwork, NETWORK_NAMES } from "@backstage/social/networks";
import type { Metadata } from "next";
import { SocialGate } from "../gate";
import { SocialHead } from "../head";
import { Accounts, type Outcome } from "./accounts";

export const metadata: Metadata = { title: "Social accounts" };

/** Why a network's account was not linked, by the word in the address. */
function readFailure(name: string, why: string | string[] | undefined) {
  switch (why) {
    case "closed":
      return `${name} is not available here.`;
    case "full":
      return `Your ${name} account is not linked, because you have the most accounts you can link. Unlink one first, then try it again.`;
    case "old":
      return `Your ${name} account is not linked, because this sign-in is no longer good. Start it again.`;
    default:
      return `${name} did not link your account. Try it again.`;
  }
}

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
      words: readFailure(NETWORK_NAMES[query.failed], query.why),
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
