"use client";

import { toast } from "@yusufceng1z/ding-react";
import { useEffect, useState } from "react";
import {
  getAnalyticsEnabled,
  getPerfMonitoringEnabled,
  setAnalyticsEnabled,
  setPerfMonitoringEnabled,
} from "@/lib/analytics-prefs";
import {
  switchOff as playSwitchOff,
  switchOn as playSwitchOn,
} from "@/lib/sounds";
import { getSoundsEnabled, setSoundsEnabled } from "@/lib/sounds-prefs";

interface Setting {
  body: string;
  /** Applies the change; the switch and the toast are handled for it. */
  apply: (enabled: boolean) => void;
  id: "analytics" | "perf" | "sounds";
  read: () => boolean;
  title: string;
}

const SETTINGS: readonly Setting[] = [
  {
    id: "analytics",
    title: "Product analytics",
    body: "Page views and clicks on these account pages, with PostHog, so we can see what to fix.",
    read: getAnalyticsEnabled,
    apply: (enabled) => {
      setAnalyticsEnabled(enabled);
      // The saved choice counts from here on. This tells a PostHog that is
      // already running; one that starts later reads the choice itself.
      import("@/lib/posthog").then(
        ({ posthog }) => {
          if (getAnalyticsEnabled()) {
            posthog.opt_in_capturing();
          } else {
            posthog.opt_out_capturing();
          }
        },
        () => undefined
      );
    },
  },
  {
    id: "perf",
    title: "Page speed",
    body: "How fast these pages load, with Axiom, so we can find slow ones.",
    read: getPerfMonitoringEnabled,
    apply: setPerfMonitoringEnabled,
  },
  {
    id: "sounds",
    title: "Sound effects",
    body: "Soft clicks and chimes when you press buttons on this site.",
    read: getSoundsEnabled,
    apply: setSoundsEnabled,
  },
];

/** House settings: the analytics this site keeps, and its sounds. */
export function SettingsTab() {
  const [values, setValues] = useState<Record<Setting["id"], boolean>>({
    analytics: true,
    perf: true,
    sounds: true,
  });

  useEffect(() => {
    const read = () =>
      setValues({
        analytics: getAnalyticsEnabled(),
        perf: getPerfMonitoringEnabled(),
        sounds: getSoundsEnabled(),
      });
    read();
    // Back and Forward can bring this page back from the browser's memory as
    // it was left, and another tab can flip a switch. Read the saved choices
    // again then, so each switch shows what is saved.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        read();
      }
    };
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("storage", read);
    };
  }, []);

  function change(setting: Setting, enabled: boolean) {
    setValues((current) => ({ ...current, [setting.id]: enabled }));
    setting.apply(enabled);
    if (enabled) {
      playSwitchOn();
    } else {
      playSwitchOff();
    }
    toast.success(`${setting.title} ${enabled ? "on" : "off"}`);
  }

  return (
    <section className="ac-card">
      <span className="bh-sign ac-card-kicker">House settings</span>
      <h2 className="bh-display bh-h3">What this site keeps.</h2>
      <ul className="ac-settings">
        {SETTINGS.map((setting) => {
          const on = values[setting.id];
          return (
            <li key={setting.id}>
              <div>
                <strong id={`${setting.id}-label`}>{setting.title}</strong>
                <p>{setting.body}</p>
              </div>
              <button
                aria-checked={on}
                aria-labelledby={`${setting.id}-label`}
                className="ac-switch-toggle"
                // While the account loads, Skullet draws the switch as one
                // block instead of letting its green fill show round the bone.
                onClick={() => change(setting, !on)}
                role="switch"
                skullet-block=""
                type="button"
              >
                <span aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      <p className="ac-card-foot">
        The app has its own switches in Settings. See{" "}
        <a href="/privacy#analytics">what each one sends</a>.
      </p>
    </section>
  );
}
