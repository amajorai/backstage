"use client";

import { NETWORK_NAMES } from "@backstage/social/networks";
import Link from "next/link";
import type { SocialAccount } from "@/lib/social/types";
import { NetworkMark } from "./network-mark";

/** Which linked accounts the post goes to. */
export function AccountsField({
  accounts,
  chosen,
  onChange,
}: {
  accounts: SocialAccount[];
  chosen: string[];
  onChange: (chosen: string[]) => void;
}) {
  return (
    <fieldset className="ac-card so-field">
      <legend className="bh-display bh-h3">Where it goes</legend>
      {accounts.length === 0 ? (
        <p className="so-quiet">
          The accounts of this post are unlinked.{" "}
          <Link className="so-link" href="/social/accounts">
            Link an account
          </Link>
        </p>
      ) : null}
      <ul className="so-picks">
        {accounts.map((account) => {
          const on = chosen.includes(account.id);
          const expired = account.status === "expired";
          return (
            <li key={account.id}>
              <label className="so-pick">
                <input
                  checked={on}
                  // One that was chosen before its login ended can still go.
                  disabled={expired && !on}
                  onChange={() =>
                    onChange(
                      on
                        ? chosen.filter((id) => id !== account.id)
                        : [...chosen, account.id]
                    )
                  }
                  type="checkbox"
                />
                <NetworkMark network={account.network} />
                <span>
                  <strong>{account.name}</strong>
                  <small>{NETWORK_NAMES[account.network]}</small>
                </span>
              </label>
              {expired ? (
                <Link className="so-link" href="/social/accounts">
                  Link it again
                </Link>
              ) : null}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
