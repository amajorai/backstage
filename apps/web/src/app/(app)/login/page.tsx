"use client";

import { useEffect, useRef, useState } from "react";
import { SITE_NAME } from "@/components/landing/content";
import SignInForm from "@/components/sign-in-form";
import SignUpForm from "@/components/sign-up-form";

export default function LoginPage() {
  const [showSignIn, setShowSignIn] = useState(false);
  const switched = useRef(false);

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
  };

  return showSignIn ? (
    <SignInForm onSwitchToSignUp={() => show(false)} />
  ) : (
    <SignUpForm onSwitchToSignIn={() => show(true)} />
  );
}
