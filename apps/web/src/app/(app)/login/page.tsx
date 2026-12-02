"use client";

import { useState } from "react";

import SignInForm from "@/components/sign-in-form";
import SignUpForm from "@/components/sign-up-form";

export default function LoginPage() {
  const [showSignIn, setShowSignIn] = useState(false);

  return (
    <section className="lg-room bs-on-stage">
      <div aria-hidden="true" className="lg-wall" />
      <div className="lg-mirror">
        <div className="lg-glass">
          {showSignIn ? (
            <SignInForm onSwitchToSignUp={() => setShowSignIn(false)} />
          ) : (
            <SignUpForm onSwitchToSignIn={() => setShowSignIn(true)} />
          )}
        </div>
      </div>
      <div aria-hidden="true" className="lg-table" />
    </section>
  );
}
