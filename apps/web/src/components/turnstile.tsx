import { type Ref, useEffect, useImperativeHandle, useRef } from "react";

/**
 * The public Turnstile site key of backstage.amajor.ai (it also allows
 * localhost). It is not a secret: the matching secret lives only on the
 * account server, as TURNSTILE_SECRET_KEY.
 */
export const TURNSTILE_SITE_KEY =
  process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "0x4AAAAAAGiaycLqZ2Kna-Yy";

/** The request header the account server reads the check's token from. */
export const CAPTCHA_HEADER = "x-captcha-response";

/** What to say when the check cannot run. */
export const CAPTCHA_FAILED =
  "The check that you are human could not load. Turn off content blockers for this page, then reload it.";

const SCRIPT_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface TurnstileApi {
  remove: (widgetId: string) => void;
  render: (
    container: HTMLElement,
    options: {
      "after-interactive-callback": () => void;
      appearance: "interaction-only";
      "before-interactive-callback": () => void;
      callback: (token: string) => void;
      "error-callback": () => void;
      "expired-callback": () => void;
      sitekey: string;
      size: "flexible";
      theme: "auto";
    }
  ) => string;
  reset: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptLoad: Promise<TurnstileApi> | undefined;

/** Loads Cloudflare's script once for the page, however many forms mount. */
function loadTurnstile(): Promise<TurnstileApi> {
  scriptLoad ??= new Promise<TurnstileApi>((resolve, reject) => {
    if (window.turnstile) {
      resolve(window.turnstile);
      return;
    }
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => {
      if (window.turnstile) {
        resolve(window.turnstile);
      } else {
        reject(new Error("Turnstile did not start"));
      }
    };
    script.onerror = () => reject(new Error("Turnstile did not load"));
    document.head.append(script);
  }).catch((error: unknown) => {
    // A later mount may try again, for example after the network returns.
    scriptLoad = undefined;
    throw error;
  });
  return scriptLoad;
}

/**
 * Resolves when the page has loaded and gone quiet, or at the visitor's first
 * press or key if that comes sooner. Cloudflare's check is over 1 MB, so it
 * waits until the form is on screen and ready to type in.
 */
function pageIsQuiet(): Promise<void> {
  return new Promise<void>((resolve) => {
    const start = () => {
      window.removeEventListener("pointerdown", start);
      window.removeEventListener("keydown", start);
      resolve();
    };
    const onLoad = () => {
      if ("requestIdleCallback" in window) {
        window.requestIdleCallback(start, { timeout: 2000 });
      } else {
        setTimeout(start, 200);
      }
    };
    window.addEventListener("pointerdown", start, { passive: true });
    window.addEventListener("keydown", start);
    if (document.readyState === "complete") {
      onLoad();
    } else {
      window.addEventListener("load", onLoad, { once: true });
    }
  });
}

export interface TurnstileHandle {
  /** Asks for a new token. A token works for one request only. */
  reset: () => void;
}

/**
 * Cloudflare's human check. It stays out of sight unless Cloudflare needs the
 * visitor to do something. `onToken` gets the token to send with the form, or
 * null while there is none; `onError` runs when the check cannot run at all.
 */
export function Turnstile({
  onError,
  onToken,
  ref,
}: {
  onError: () => void;
  onToken: (token: string | null) => void;
  ref?: Ref<TurnstileHandle>;
}) {
  const container = useRef<HTMLDivElement>(null);
  const widget = useRef<{ api: TurnstileApi; id: string } | null>(null);
  // The latest callbacks, so the widget is made once and not on every render.
  const callbacks = useRef({ onError, onToken });
  useEffect(() => {
    callbacks.current = { onError, onToken };
  });

  useImperativeHandle(ref, () => ({
    reset: () => {
      callbacks.current.onToken(null);
      if (widget.current) {
        widget.current.api.reset(widget.current.id);
      }
    },
  }));

  useEffect(() => {
    let gone = false;
    pageIsQuiet()
      .then(loadTurnstile)
      .then((api) => {
        if (gone || !container.current) {
          return;
        }
        const id = api.render(container.current, {
          sitekey: TURNSTILE_SITE_KEY,
          appearance: "interaction-only",
          size: "flexible",
          theme: "auto",
          callback: (token) => callbacks.current.onToken(token),
          "expired-callback": () => callbacks.current.onToken(null),
          "error-callback": () => {
            callbacks.current.onToken(null);
            callbacks.current.onError();
          },
          // The box takes room in the form only while it asks for something.
          "before-interactive-callback": () => {
            container.current?.setAttribute("data-interactive", "");
          },
          "after-interactive-callback": () => {
            container.current?.removeAttribute("data-interactive");
          },
        });
        widget.current = { api, id };
      })
      .catch(() => {
        if (!gone) {
          callbacks.current.onError();
        }
      });
    return () => {
      gone = true;
      if (widget.current) {
        widget.current.api.remove(widget.current.id);
        widget.current = null;
      }
    };
  }, []);

  return <div className="ac-captcha" ref={container} />;
}
