"use client";

import { useEffect, useRef, useState } from "react";
import { SITE_NAME } from "@/components/landing/content";
import SignInForm, { type SignInReason } from "@/components/sign-in-form";
import SignUpForm from "@/components/sign-up-form";

export default function LoginPage() {
  const [showSignIn, setShowSignIn] = useState(false);
  const [reason, setReason] = useState<SignInReason>("visit");
  const switched = useRef(false);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    // The account server sends a signed-out visitor here from the link in the
    // verification mail (packages/auth/src/verification-session.ts).
    const confirming = query.get("verify") === "sign-in";
    // The account page sends them here when that link no longer works.
    const spent = query.get("verify") === "spent";
    const reset = query.get("reset") === "done";
    if (confirming) {
      setReason("confirm-email");
    } else if (spent) {
      setReason("spent-link");
    } else if (reset) {
      setReason("new-password");
    }
    if (confirming || spent || reset || query.get("form") === "sign-in") {
      setShowSignIn(true);
    }
  }, []);

  useEffect(() => {
    // The tab names the form on screen, as a new page would.
    document.title = `${showSignIn ? "Sign in" : "Create an account"} | ${SITE_NAME}`;
    // The button that switched forms is gone with the old form, so focus goes
    // to the first field of the new one (each input's id is its field name).
    if (switched.current) {
      document.getElementById(showSignIn ? "email" : "name")?.focus();
    }
  }, [showSignIn]);

  const show = (signIn: boolean) => {
    switched.current = true;
    setShowSignIn(signIn);
    // A reload or a shared link opens the same form.
    window.history.replaceState(
      null,
      "",
      signIn ? "?form=sign-in" : window.location.pathname
    );
  };

  return showSignIn ? (
    <SignInForm onSwitchToSignUp={() => show(false)} reason={reason} />
  ) : (
    <SignUpForm onSwitchToSignIn={() => show(true)} />
  );
}
