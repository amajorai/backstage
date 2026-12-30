"use client";

import { type ReactNode, useRef, useState } from "react";
import { authErrorWords, runAuthCall } from "@/lib/auth-answer";
import { authClient } from "@/lib/auth-client";
import {
  click as playClick,
  error as playError,
  success as playSuccess,
} from "@/lib/sounds";
import { CAPTCHA_FAILED, CAPTCHA_HEADER, Turnstile } from "./turnstile";

/** better-auth's answer when the address was confirmed in the meantime. */
const CONFIRMED =
  "YOU_CAN_ONLY_SEND_A_VERIFICATION_EMAIL_TO_AN_UNVERIFIED_EMAIL";

const WORDS = {
  first: {
    title: "Check your inbox first.",
    body: "We sent a link to your email when you made this account. Open it to confirm the address, then come back here to see your ticket. No mail, or did you wait too long? We can send a new link.",
  },
  spent: {
    title: "That link no longer works.",
    body: "A link works for one hour. Get a new one, and open it in this browser to confirm your address.",
  },
  sent: {
    title: "Check your inbox.",
    body: "A new link is on its way. Open it in this browser within the hour. Nothing after a few minutes? Look in your spam folder.",
  },
} as const;

/**
 * The ticket card while the account's email is not confirmed. Only a link from
 * a mail confirms it and a link lasts an hour, so this can send a new one.
 */
export function VerifyEmailCard({
  children,
  email,
  spent,
}: {
  /** Other buttons of the card. */
  children?: ReactNode;
  email: string;
  /** The visitor just came from a link that did not work any more. */
  spent: boolean;
}) {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [problem, setProblem] = useState("");
  const asked = useRef(false);
  const asks = spent ? "spent" : "first";
  const { body, title } = WORDS[state === "sent" ? "sent" : asks];

  function fail(words: string) {
    playError();
    setProblem(words);
    setState("idle");
  }

  /** Runs with each token of the human check. One press sends one mail. */
  function send(token: string | null) {
    if (!token || asked.current) {
      return;
    }
    asked.current = true;
    runAuthCall(
      (callbacks) =>
        authClient.sendVerificationEmail(
          { callbackURL: "/dashboard", email },
          callbacks
        ),
      {
        headers: { [CAPTCHA_HEADER]: token },
        onError: ({ error }) => {
          if (error.code === CONFIRMED) {
            window.location.assign("/dashboard");
            return;
          }
          fail(authErrorWords(error));
        },
        onSuccess: () => {
          playSuccess();
          setState("sent");
        },
      }
    );
  }

  return (
    <section className="ac-card ac-ticket-card">
      <span className="bh-sign ac-card-kicker">Your ticket</span>
      <h2 className="bh-display bh-h3">{title}</h2>
      <p aria-live="polite" className="ac-card-body">
        {body}
      </p>
      {/* The human check loads only for someone who asks for a mail. */}
      {state === "sending" && (
        <Turnstile onError={() => fail(CAPTCHA_FAILED)} onToken={send} />
      )}
      {problem && (
        <p className="ac-captcha-note" role="alert">
          {problem}
        </p>
      )}
      <div className="bh-cta-row">
        <button
          className="bh-btn"
          data-look="velvet"
          disabled={state === "sending"}
          onClick={() => {
            playClick();
            asked.current = false;
            setProblem("");
            setState("sending");
          }}
          type="button"
        >
          {state === "sending" ? "One moment..." : "Send a new link"}
        </button>
        {children}
      </div>
    </section>
  );
}
