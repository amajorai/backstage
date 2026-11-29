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
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  click as playClick,
  dialogClose as playDialogClose,
  dialogOpen as playDialogOpen,
  error as playError,
  success as playSuccess,
} from "@/lib/sounds";
import { cn } from "@/lib/utils";

export const CHECKOUT_URL =
  process.env.NEXT_PUBLIC_POLAR_CHECKOUT_URL ??
  "https://sandbox-api.polar.sh/v1/checkout-links/polar_cl_aGUui9yb3Gb4ebQMX2FFj13h4kBHGKrVW29fM0Nqp2m/redirect";
export const GITHUB_URL = "https://github.com/amajorai/backstage";

/** Launch price and list price in USD. Keep in step with the Polar product. */
export const PRICE = 29;
export const LIST_PRICE = 59;

export const ACTS = [
  {
    id: "act-1",
    cls: "bs-act-1",
    no: "I",
    name: "The Take",
    role: "Screen recorder",
  },
  {
    id: "act-2",
    cls: "bs-act-2",
    no: "II",
    name: "The Cut",
    role: "Video editor",
  },
  {
    id: "act-3",
    cls: "bs-act-3",
    no: "III",
    name: "The Poster",
    role: "Image studio",
  },
  {
    id: "act-4",
    cls: "bs-act-4",
    no: "IV",
    name: "The Crew",
    role: "AI agents",
  },
] as const;

const TRAILING_ZERO_RE = /\.0$/;

function formatStars(n: number): string {
  if (n >= 1000) {
    return `${(n / 1000).toFixed(1).replace(TRAILING_ZERO_RE, "")}k`;
  }
  return String(n);
}

export function useGitHubStars(): string | null {
  const [stars, setStars] = useState<string | null>(null);

  useEffect(() => {
    fetch("https://api.github.com/repos/amajorai/backstage")
      .then((r) => r.json())
      .then((d) => {
        if (typeof d.stargazers_count === "number") {
          setStars(formatStars(d.stargazers_count));
        }
      })
      .catch(() => {
        // The star count is decoration. Leave it out when GitHub is unreachable.
      });
  }, []);

  return stars;
}

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return reduced;
}

export function useMediaQuery(media: string): boolean {
  const [matches, setMatches] = useState(false);

  useEffect(() => {
    const query = window.matchMedia(media);
    const update = () => setMatches(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [media]);

  return matches;
}

export function GitHubIcon({ size = 15 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <path d="M12 .5A12 12 0 0 0 0 12.5a12 12 0 0 0 8.2 11.4c.6.1.8-.3.8-.6v-2.1c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1.1-.8.1-.8.1-.8 1.3.1 1.9 1.3 1.9 1.3 1.1 1.9 2.9 1.4 3.7 1 .1-.8.4-1.4.7-1.7-2.7-.3-5.5-1.3-5.5-6 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.7 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.7-2.8 5.7-5.5 6 .4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 24 12.5 12 12 0 0 0 12 .5Z" />
    </svg>
  );
}

const CURTAIN_PANEL =
  "M140 96 H218 Q244 96 244 122 C244 198 206 262 158 292 C150 298 150 314 158 320 C184 340 198 368 198 392 Q198 416 174 416 H140 Q96 416 96 372 V140 Q96 96 140 96 Z";
const CURTAIN_FOLD = "M178 126 C178 190 162 242 134 274";

/** The Backstage mark: a pair of stage curtains, tied back. */
export function CurtainMark({
  size = 18,
  fold = true,
}: {
  size?: number;
  fold?: boolean;
}) {
  const maskId = useId();
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      height={size}
      viewBox="88 88 336 336"
      width={size}
    >
      {fold ? (
        <mask
          height="512"
          id={maskId}
          maskUnits="userSpaceOnUse"
          width="512"
          x="0"
          y="0"
        >
          <rect fill="#fff" height="512" width="512" />
          <path
            d={CURTAIN_FOLD}
            fill="none"
            stroke="#000"
            strokeLinecap="round"
            strokeWidth="12"
          />
          <path
            d={CURTAIN_FOLD}
            fill="none"
            stroke="#000"
            strokeLinecap="round"
            strokeWidth="12"
            transform="translate(512 0) scale(-1 1)"
          />
        </mask>
      ) : null}
      <g mask={fold ? `url(#${maskId})` : undefined}>
        <path d={CURTAIN_PANEL} />
        <path d={CURTAIN_PANEL} transform="translate(512 0) scale(-1 1)" />
      </g>
    </svg>
  );
}

export function Brand() {
  return (
    <a className="bs-brand" href="/">
      <span className="bs-brand-tile">
        <CurtainMark fold={false} size={17} />
      </span>
      Backstage
    </a>
  );
}

/** Scenery flies in from above the first time it scrolls into view. */
export function Reveal({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          el.dataset.in = "";
          observer.disconnect();
        }
      },
      { rootMargin: "0px 0px -10% 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      className={cn("bs-reveal", className)}
      ref={ref}
      style={{ "--d": `${delay}ms` } as CSSProperties}
    >
      {children}
    </div>
  );
}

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
