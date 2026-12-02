"use client";

import { Label } from "@repo/ui/label";
import { Switch } from "@repo/ui/switch";
import posthog from "posthog-js";
import { useEffect, useState } from "react";
import { sileo } from "sileo";
import {
  getAnalyticsEnabled,
  getPerfMonitoringEnabled,
  setAnalyticsEnabled,
  setPerfMonitoringEnabled,
} from "@/lib/analytics-prefs";
import * as sounds from "@/lib/sounds";
import { getSoundsEnabled, setSoundsEnabled } from "@/lib/sounds-prefs";

export function SettingsTab() {
  const [analytics, setAnalytics] = useState(true);
  const [perf, setPerf] = useState(true);
  const [soundsEnabled, setSoundsEnabledState] = useState(true);

  useEffect(() => {
    setAnalytics(getAnalyticsEnabled());
    setPerf(getPerfMonitoringEnabled());
    setSoundsEnabledState(getSoundsEnabled());
  }, []);

  function handleAnalyticsChange(enabled: boolean) {
    setAnalytics(enabled);
    setAnalyticsEnabled(enabled);
    if (enabled) {
      posthog.opt_in_capturing();
      sounds.switchOn();
    } else {
      posthog.opt_out_capturing();
      sounds.switchOff();
    }
    sileo.success({
      title: enabled
        ? "Product Analytics enabled"
        : "Product Analytics disabled",
    });
  }

  function handlePerfChange(enabled: boolean) {
    setPerf(enabled);
    setPerfMonitoringEnabled(enabled);
    if (enabled) {
      sounds.switchOn();
    } else {
      sounds.switchOff();
    }
    sileo.success({
      title: enabled
        ? "Performance Monitoring enabled"
        : "Performance Monitoring disabled",
    });
  }

  function handleSoundsChange(enabled: boolean) {
    setSoundsEnabledState(enabled);
    setSoundsEnabled(enabled);
    if (enabled) {
      sounds.switchOn();
      sileo.success({ title: "Sound effects enabled" });
    } else {
      sileo.success({ title: "Sound effects disabled" });
    }
  }

  return (
    <div className="db-settings">
      <section className="db-group">
        <div className="db-group-head">
          <h2 className="bs-display">Analytics &amp; telemetry</h2>
          <p>Choose what this site may collect about how you use it.</p>
        </div>

        <div className="db-row">
          <div>
            <Label htmlFor="analytics-toggle">Product analytics</Label>
            <p>
              Page views and clicks, so we can see what to fix. Sent to
              PostHog.
            </p>
          </div>
          <Switch
            checked={analytics}
            id="analytics-toggle"
            onCheckedChange={handleAnalyticsChange}
          />
        </div>

        <div className="db-row">
          <div>
            <Label htmlFor="perf-toggle">Performance monitoring</Label>
            <p>How fast pages load (Core Web Vitals). Sent to Axiom.</p>
          </div>
          <Switch
            checked={perf}
            id="perf-toggle"
            onCheckedChange={handlePerfChange}
          />
        </div>
      </section>

      <section className="db-group">
        <div className="db-group-head">
          <h2 className="bs-display">Preferences</h2>
          <p>How the site feels.</p>
        </div>

        <div className="db-row">
          <div>
            <Label htmlFor="sounds-toggle">Sound effects</Label>
            <p>Little sounds for clicks, forms and switches.</p>
          </div>
          <Switch
            checked={soundsEnabled}
            id="sounds-toggle"
            onCheckedChange={handleSoundsChange}
          />
        </div>
      </section>
    </div>
  );
}
