"use client";

import { NETWORK_NAMES } from "@backstage/social/networks";
import { toast } from "@yusufceng1z/ding-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { errorWords, unlinkAccount } from "@/lib/social/api";
import { formatDay } from "@/lib/social/time";
import type { SocialAccount, SocialSetup } from "@/lib/social/types";
import {
  click as playClick,
  error as playError,
  success as playSuccess,
} from "@/lib/sounds";
import { ConfirmDialog } from "../confirm-dialog";
import { NetworkMark } from "../network-mark";
import { LinkOptions } from "./link-options";

export interface Outcome {
  good: boolean;
  words: string;
}

function accountWords({ endsAt, network, status }: SocialAccount): string {
  const name = NETWORK_NAMES[network];
  if (status === "expired") {
    return `${name} ended the login. Link the account again.`;
  }
  return endsAt
    ? `${name}. Link it again before ${formatDay(new Date(endsAt))}.`
    : name;
}

function AccountRow({ account }: { account: SocialAccount }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  async function unlink() {
    playClick();
    setBusy(true);
    try {
      await unlinkAccount(account.id);
      playSuccess();
      toast.success(`${account.name} is unlinked.`);
      setAsking(false);
      router.refresh();
    } catch (error) {
      playError();
      toast.error(errorWords(error));
    }
    setBusy(false);
  }

  return (
    <li>
      <NetworkMark network={account.network} />
      <div>
        <strong>{account.name}</strong>
        <p data-bad={account.status === "expired" ? "" : undefined}>
          {accountWords(account)}
        </p>
      </div>
      <button
        aria-label={`Unlink ${account.name} on ${NETWORK_NAMES[account.network]}`}
        className="bh-btn"
        data-look="quiet"
        data-size="sm"
        onClick={() => {
          playClick();
          setAsking(true);
        }}
        type="button"
      >
        Unlink
      </button>
      <ConfirmDialog
        action="Unlink"
        body="Posts that still wait for this account will not go out. What is already posted stays."
        busy={busy}
        onConfirm={unlink}
        onOpenChange={setAsking}
        open={asking}
        stay="Keep it"
        title={`Unlink ${account.name}?`}
      />
    </li>
  );
}

/** The linked accounts, and the networks one can link. */
export function Accounts({
  outcome,
  setup,
}: {
  outcome: Outcome | null;
  setup: SocialSetup;
}) {
  const { accounts } = setup;

  // The message is for this visit. A reload or a bookmark does not repeat it.
  useEffect(() => {
    if (outcome) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [outcome]);

  return (
    <div className="bh-wrap ac-room">
      {outcome ? (
        <div
          className="so-note so-wide"
          data-kind={outcome.good ? "good" : "bad"}
          role={outcome.good ? "status" : "alert"}
        >
          <p>{outcome.words}</p>
        </div>
      ) : null}
      <section className="ac-card">
        <h2 className="bh-display bh-h3">Linked accounts</h2>
        {accounts.length > 0 ? (
          <ul className="ac-settings so-accounts">
            {accounts.map((account) => (
              <AccountRow account={account} key={account.id} />
            ))}
          </ul>
        ) : (
          <p className="ac-card-body">
            No account yet. Link one to write your first post.
          </p>
        )}
      </section>
      <LinkOptions
        mastodonServers={setup.mastodonServers}
        networks={setup.networks}
      />
    </div>
  );
}
