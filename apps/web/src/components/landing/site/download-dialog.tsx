"use client";

import { Button } from "@repo/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@repo/ui/dialog";
import { Input } from "@repo/ui/input";
import { ArrowRight, Loader2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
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

  const didMountRef = useRef(false);
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    if (open) {
      playDialogOpen();
    } else {
      playDialogClose();
    }
  }, [open]);

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!(name.trim() && email.trim())) {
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
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-w-sm">
        {submitState === "success" ? (
          <div className="flex flex-col items-center gap-4 py-4 text-center">
            <SuccessCheck />
            <div>
              <p className="font-medium text-foreground">Check your inbox</p>
              <p className="mt-1 text-muted-foreground text-sm">
                We sent your download link to {email}
              </p>
            </div>
          </div>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="text-foreground">
                Get the download link
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                Tell us where to send it.
              </DialogDescription>
            </DialogHeader>
            <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
              <Input
                autoFocus
                className="h-14 text-lg"
                disabled={submitState === "loading"}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                type="text"
                value={name}
              />
              <Input
                className="h-14 text-lg"
                disabled={submitState === "loading"}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                type="email"
                value={email}
              />
              {submitState === "error" && (
                <p className="text-destructive text-sm">{errorMsg}</p>
              )}
              <Button
                className="h-14 w-full text-lg"
                disabled={
                  !(name.trim() && email.trim()) || submitState === "loading"
                }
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
                    <ArrowRight className="ml-2 size-4" />
                  </>
                )}
              </Button>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
