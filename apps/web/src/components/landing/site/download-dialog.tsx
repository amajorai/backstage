"use client";

import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaContent,
  CredenzaDescription,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { DialogContainerContext } from "@repo/ui/dialog-container";
import { Input } from "@repo/ui/input";
import { ArrowRight, Loader2 } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import "./download-dialog.css";
import {
  click as playClick,
  dialogClose as playDialogClose,
  dialogOpen as playDialogOpen,
  error as playError,
  success as playSuccess,
} from "@/lib/sounds";

// ─── Animated success check ───────────────────────────────────────────
function SuccessCheck() {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const id = requestAnimationFrame(() => {
      el.dataset.state = "in";
    });
    return () => cancelAnimationFrame(id);
  }, []);

  return (
    <span
      aria-hidden="true"
      className="t-success-check"
      data-state="out"
      ref={ref}
    >
      <svg
        aria-hidden="true"
        fill="none"
        height="48"
        viewBox="0 0 24 24"
        width="48"
      >
        <circle cx="12" cy="12" fill="rgb(16 185 129 / 0.15)" r="12" />
        <path
          d="M 5 12 L 10 17 L 19 8"
          stroke="#34d399"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.5"
        />
      </svg>
    </span>
  );
}

// ─── Download email dialog ────────────────────────────────────────────
// Browser only: the home page loads it on demand (landing/index.tsx).
export function DownloadEmailDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [submitState, setSubmitState] = useState<
    "idle" | "loading" | "success" | "error"
  >("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const nameId = useId();
  const emailId = useId();
  const doneRef = useRef<HTMLParagraphElement>(null);
  // The form mounts inside the site frame, so it wears the site's colours
  // and follows the light switch.
  const [site] = useState(() => document.querySelector<HTMLElement>(".bh"));
  const siteRef = useRef(site);

  // Once the link is sent the form is gone, so focus moves to the message.
  useEffect(() => {
    if (submitState === "success") {
      doneRef.current?.focus();
    }
  }, [submitState]);

  // It can arrive already open: the page loads it on demand.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open === wasOpen.current) {
      return;
    }
    wasOpen.current = open;
    if (open) {
      // After a send it opens with the form again, so that a wrong address can
      // be corrected.
      setSubmitState((state) => (state === "success" ? "idle" : state));
      playDialogOpen();
    } else {
      playDialogClose();
    }
  }, [open]);

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      // Empty fields are stopped by `required`; this catches only spaces.
      if (!(name.trim() && email.trim())) {
        setErrorMsg("Enter your name and email.");
        setSubmitState("error");
        return;
      }
      playClick();
      setSubmitState("loading");
      try {
        const res = await fetch("/api/send-download", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: name.trim(), email: email.trim() }),
        });
        if (res.ok) {
          setSubmitState("success");
          playSuccess();
        } else {
          const data = await res.json().catch(() => ({}));
          setErrorMsg(
            (data as { error?: string }).error ?? "Something went wrong"
          );
          setSubmitState("error");
          playError();
        }
      } catch {
        setErrorMsg("Something went wrong. Try again.");
        setSubmitState("error");
        playError();
      }
    },
    [name, email]
  );

  return (
    <DialogContainerContext.Provider value={siteRef}>
      <Credenza onOpenChange={onOpenChange} open={open}>
        <CredenzaContent className="t-modal max-w-sm">
          {submitState === "success" ? (
            <div className="flex flex-col items-center gap-4 py-4 text-center">
              {/* The dialog keeps a name once the form's title is gone. */}
              <CredenzaTitle className="sr-only">
                Download link sent
              </CredenzaTitle>
              <SuccessCheck />
              <div>
                <p
                  className="font-medium text-foreground outline-none"
                  ref={doneRef}
                  tabIndex={-1}
                >
                  Check your inbox
                </p>
                <p className="mt-1 text-muted-foreground text-sm">
                  We sent your download link to {email}
                </p>
              </div>
            </div>
          ) : (
            <>
              <CredenzaHeader>
                <CredenzaTitle className="text-foreground">
                  Get the download link
                </CredenzaTitle>
                <CredenzaDescription className="text-muted-foreground">
                  Tell us where to send it.
                </CredenzaDescription>
              </CredenzaHeader>
              <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
                {/* The placeholders vanish while typing, so each field also
                  has a label for screen readers. */}
                <label className="sr-only" htmlFor={nameId}>
                  Your name
                </label>
                <Input
                  autoComplete="name"
                  autoFocus
                  className="h-14 text-lg"
                  disabled={submitState === "loading"}
                  id={nameId}
                  name="name"
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  required
                  type="text"
                  value={name}
                />
                <label className="sr-only" htmlFor={emailId}>
                  Email
                </label>
                <Input
                  autoCapitalize="none"
                  autoComplete="email"
                  autoCorrect="off"
                  className="h-14 text-lg"
                  disabled={submitState === "loading"}
                  id={emailId}
                  inputMode="email"
                  name="email"
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  spellCheck={false}
                  type="email"
                  value={email}
                />
                {submitState === "error" && (
                  <p className="text-destructive text-sm" role="alert">
                    {errorMsg}
                  </p>
                )}
                {/* Stays enabled when empty, so a press shows what is missing
                  instead of doing nothing. Off only while sending. */}
                <Button
                  className="h-14 w-full text-lg"
                  disabled={submitState === "loading"}
                  size="lg"
                  type="submit"
                  variant="contrast"
                >
                  {submitState === "loading" ? (
                    <>
                      <Loader2 className="mr-2 size-4 animate-spin" />
                      Sending...
                    </>
                  ) : (
                    <>
                      Send
                      <span className="t-learn-arrow ml-2">
                        <ArrowRight aria-hidden="true" className="size-4" />
                      </span>
                    </>
                  )}
                </Button>
              </form>
            </>
          )}
        </CredenzaContent>
      </Credenza>
    </DialogContainerContext.Provider>
  );
}
