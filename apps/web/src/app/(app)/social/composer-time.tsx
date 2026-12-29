"use client";

import { useId } from "react";
import type { Draft } from "@/lib/social/draft";
import {
  inAnHour,
  toField,
  tomorrowMorning,
  zoneName,
} from "@/lib/social/time";
import { click as playClick } from "@/lib/sounds";

const QUICK = [
  { name: "In an hour", when: inAnHour },
  { name: "Tomorrow at 9:00", when: tomorrowMorning },
];

/** When the post goes out: now, or at a day and a time. */
export function TimeField({
  at,
  now,
  onChange,
}: {
  at: string;
  now: boolean;
  onChange: (part: Partial<Draft>) => void;
}) {
  const id = useId();
  return (
    <fieldset className="ac-card so-field">
      <legend className="bh-display bh-h3">When it goes out</legend>
      <div className="so-choice">
        {[false, true].map((atOnce) => (
          <button
            aria-pressed={now === atOnce}
            key={String(atOnce)}
            onClick={() => {
              playClick();
              onChange({ now: atOnce });
            }}
            type="button"
          >
            {atOnce ? "Now" : "At a set time"}
          </button>
        ))}
      </div>
      {now ? (
        <p className="so-quiet">It goes out as soon as you press Post now.</p>
      ) : (
        <>
          <div className="ac-field">
            <label htmlFor={id}>Day and time</label>
            <input
              id={id}
              min={toField(new Date())}
              onChange={(event) => onChange({ at: event.target.value })}
              type="datetime-local"
              value={at}
            />
          </div>
          <div className="bh-cta-row">
            {QUICK.map((quick) => (
              <button
                className="bh-btn"
                data-size="sm"
                key={quick.name}
                onClick={() => {
                  playClick();
                  onChange({ at: toField(quick.when(new Date())) });
                }}
                type="button"
              >
                {quick.name}
              </button>
            ))}
          </div>
          <p className="so-quiet">
            Your time zone: {zoneName()}. You can close this page and your
            computer after you scheduled the post.
          </p>
        </>
      )}
    </fieldset>
  );
}
