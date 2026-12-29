"use client";

import { NETWORK_NAMES, type Network } from "@backstage/social/networks";
import { useState } from "react";
import { errorWords, startLink } from "@/lib/social/api";
import { click as playClick, error as playError } from "@/lib/sounds";
import { NetworkMark } from "../network-mark";
import { BlueskyDialog } from "./bluesky-dialog";

interface Option {
  key: string;
  network: Network;
  /** The Mastodon server. Empty for the other networks. */
  server: string;
  words: string;
}

function optionsOf(networks: Network[], mastodonServers: string[]): Option[] {
  return networks.flatMap((network): Option[] => {
    if (network === "mastodon") {
      return mastodonServers.map((server) => ({
        key: server,
        network,
        server,
        words: new URL(server).host,
      }));
    }
    const words =
      network === "bluesky" ? "With an app password." : "You sign in there.";
    return [{ key: network, network, server: "", words }];
  });
}

/** Every network the account server can really post to, one row each. */
export function LinkOptions({
  mastodonServers,
  networks,
}: {
  mastodonServers: string[];
  networks: Network[];
}) {
  const [asking, setAsking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [problem, setProblem] = useState("");

  async function link({ network, server }: Option) {
    playClick();
    if (network === "bluesky") {
      setAsking(true);
      return;
    }
    setLeaving(true);
    setProblem("");
    try {
      const { url } = await startLink(network, server);
      window.location.assign(url);
    } catch (error) {
      playError();
      setProblem(errorWords(error));
    }
    // Also after leaving: Back can bring this page as it was.
    setLeaving(false);
  }

  return (
    <section className="ac-card">
      <h2 className="bh-display bh-h3">Link an account</h2>
      <ul className="ac-settings so-accounts">
        {optionsOf(networks, mastodonServers).map((option) => (
          <li key={option.key}>
            <NetworkMark network={option.network} />
            <div>
              <strong>{NETWORK_NAMES[option.network]}</strong>
              <p>{option.words}</p>
            </div>
            <button
              aria-label={`Link ${NETWORK_NAMES[option.network]}${option.server ? ` on ${option.words}` : ""}`}
              className="bh-btn"
              data-look="ink"
              data-size="sm"
              disabled={leaving}
              onClick={() => link(option)}
              type="button"
            >
              Link
            </button>
          </li>
        ))}
      </ul>
      <p className="so-target-error" role="alert">
        {problem}
      </p>
      <p className="ac-card-foot">
        Backstage keeps each login encrypted. Unlink an account and its login is
        deleted.
      </p>
      <BlueskyDialog onOpenChange={setAsking} open={asking} />
    </section>
  );
}
