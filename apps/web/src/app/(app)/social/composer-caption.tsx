"use client";

import { countText } from "@backstage/social/count";
import { NETWORK_NAMES } from "@backstage/social/networks";
import { useId } from "react";
import { captionFor, type Draft } from "@/lib/social/draft";
import type { SocialAccount } from "@/lib/social/types";
import { click as playClick } from "@/lib/sounds";
import { NetworkMark } from "./network-mark";

const digits = new Intl.NumberFormat("en-GB");

function AccountCaption({
  account,
  draft,
  onChange,
  problems,
}: {
  account: SocialAccount;
  draft: Draft;
  onChange: (part: Partial<Draft>) => void;
  problems: string[];
}) {
  const fieldId = useId();
  const problemsId = useId();
  const own = draft.own[account.id];
  const text = captionFor(draft, account.id);
  const length = countText(account.network, text);
  const most = account.limits.characters;
  const where = `${account.name} on ${NETWORK_NAMES[account.network]}`;

  function toggle() {
    playClick();
    if (own === undefined) {
      onChange({ own: { ...draft.own, [account.id]: draft.text } });
      return;
    }
    const { [account.id]: _dropped, ...rest } = draft.own;
    onChange({ own: rest });
  }

  return (
    <li>
      <div className="so-target">
        <NetworkMark network={account.network} />
        <strong>{account.name}</strong>
        <span className="so-length" data-over={length > most ? "" : undefined}>
          <span className="sr-only">
            {`${digits.format(length)} of ${digits.format(most)} characters`}
          </span>
          <span aria-hidden="true">
            {digits.format(length)} / {digits.format(most)}
          </span>
        </span>
        <button
          aria-label={
            own === undefined
              ? `Write another caption for ${where}`
              : `Use the shared caption for ${where}`
          }
          className="so-link"
          onClick={toggle}
          type="button"
        >
          {own === undefined ? "Change it here" : "Use the shared one"}
        </button>
      </div>
      {own === undefined ? null : (
        <div className="ac-field">
          <label className="sr-only" htmlFor={fieldId}>
            Caption for {where}
          </label>
          <textarea
            aria-describedby={problems.length > 0 ? problemsId : undefined}
            aria-invalid={problems.length > 0 || undefined}
            id={fieldId}
            onChange={(event) =>
              onChange({
                own: { ...draft.own, [account.id]: event.target.value },
              })
            }
            rows={4}
            value={own}
          />
        </div>
      )}
      <div aria-live="polite" id={problemsId}>
        {problems.map((problem) => (
          <p className="so-target-error" key={problem}>
            {problem}
          </p>
        ))}
      </div>
    </li>
  );
}

/** The words of the post, and how they fit each network. */
export function CaptionField({
  accounts,
  draft,
  onChange,
  problems,
}: {
  /** The accounts the post goes to. */
  accounts: SocialAccount[];
  draft: Draft;
  onChange: (part: Partial<Draft>) => void;
  problems: Record<string, string[]>;
}) {
  const id = useId();
  return (
    <section className="ac-card so-field">
      <h2 className="bh-display bh-h3">
        <label htmlFor={id}>Caption</label>
      </h2>
      <div className="ac-field">
        <textarea
          id={id}
          onChange={(event) => onChange({ text: event.target.value })}
          rows={5}
          value={draft.text}
        />
      </div>
      {accounts.length > 0 ? (
        <ul className="so-targets">
          {accounts.map((account) => (
            <AccountCaption
              account={account}
              draft={draft}
              key={account.id}
              onChange={onChange}
              problems={problems[account.id] ?? []}
            />
          ))}
        </ul>
      ) : (
        <p className="so-quiet">
          Choose an account above to see how long the caption can be.
        </p>
      )}
    </section>
  );
}
