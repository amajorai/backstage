// The parts every drawing of the Backstage app on this page is built from:
// the window, its inspector panel and the controls inside it. Each control
// is a still picture until it is given a handler, and then it works.

import { clsx } from "clsx";
import type { LucideIcon } from "lucide-react";
import type { CSSProperties, ReactNode, Ref } from "react";
import "./app-window.css";
import { click as playClick } from "@/lib/sounds";
import { TabsPill } from "../site/motion";
import { BACKDROPS } from "./backdrops";

/** An app window. With a label it is one picture to screen readers. */
export function AppWindow({
  bar,
  children,
  className,
  label,
  ref,
}: {
  /** What sits in the title bar. Leave out for a window without one. */
  bar?: ReactNode;
  children: ReactNode;
  className?: string;
  label?: string;
  ref?: Ref<HTMLDivElement>;
}) {
  const picture = label ? { "aria-label": label, role: "img" } : null;

  return (
    <div className={clsx("bh-app", className)} ref={ref} {...picture}>
      {bar ? <div className="bh-app-top">{bar}</div> : null}
      {children}
    </div>
  );
}

export function Panel({ children }: { children: ReactNode }) {
  return <aside className="bh-app-panel">{children}</aside>;
}

export function PanelSection({
  children,
  title,
}: {
  children: ReactNode;
  title: string;
}) {
  return (
    <section>
      {/* An h3: every window sits under its section's h2. */}
      <h3>{title}</h3>
      {children}
    </section>
  );
}

/** A recording on its background, as the editor shows it. */
export function Take({
  background,
  children,
  corners,
  padding,
}: {
  background: string;
  children: ReactNode;
  /** Corner radius of the recording, as a CSS length. */
  corners: string;
  /** Space around the recording, as a CSS length. */
  padding: string;
}) {
  const canvas = {
    "--pad": padding,
    "--round": corners,
    background,
  } as CSSProperties;

  return (
    <div className="bh-app-stage">
      <div className="bh-app-canvas" style={canvas}>
        <div className="bh-app-shot">{children}</div>
      </div>
    </div>
  );
}

/** A slider with its name and value. It moves when given onChange. */
export function Meter({
  label,
  max = 100,
  onChange,
  value,
}: {
  label: string;
  max?: number;
  onChange?: (value: number) => void;
  value: number;
}) {
  const percent = (value / max) * 100;
  const fill = { "--v": `${percent}%` } as CSSProperties;
  const Field = onChange ? "label" : "div";

  return (
    <Field className="bh-app-field">
      <span className="bh-app-row">
        <span>{label}</span>
        <span className="bh-app-dim">{Math.round(percent)}%</span>
      </span>
      {onChange ? (
        <input
          className="bh-app-meter"
          max={max}
          min={0}
          onChange={(e) => onChange(Number(e.target.value))}
          style={fill}
          type="range"
          value={value}
        />
      ) : (
        <span className="bh-app-meter" style={fill} />
      )}
    </Field>
  );
}

/** The background swatches. They are buttons when given onSelect. */
export function Swatches({
  onSelect,
  selected,
}: {
  onSelect?: (index: number) => void;
  selected: number;
}) {
  return (
    <div className="bh-app-swatches">
      {BACKDROPS.map(([name, background], i) =>
        onSelect ? (
          <button
            aria-label={name}
            aria-pressed={selected === i}
            data-on={selected === i ? "" : undefined}
            key={name}
            onClick={() => {
              playClick();
              onSelect(i);
            }}
            style={{ background }}
            type="button"
          />
        ) : (
          <span
            data-on={selected === i ? "" : undefined}
            key={name}
            style={{ background }}
          />
        )
      )}
    </div>
  );
}

export interface SegmentOption<T extends string> {
  Icon?: LucideIcon;
  id: T;
  label: string;
}

/** A row of choices with one picked. They are buttons when given onChange. */
export function Segmented<T extends string>({
  fit,
  mark,
  onChange,
  options,
  value,
}: {
  /** Stretch to the full width with equal parts. */
  fit?: boolean;
  /** What moves with the content while it slides (useTabSlide). */
  mark?: Ref<HTMLSpanElement>;
  onChange?: (value: T) => void;
  options: readonly SegmentOption<T>[];
  value: T;
}) {
  return (
    <div className="bh-app-seg t-tabs" data-fit={fit ? "" : undefined}>
      <TabsPill active={value} />
      {mark ? (
        <span aria-hidden="true" className="t-tabs-pill" ref={mark} />
      ) : null}
      {options.map(({ Icon, id, label }) => {
        const content = (
          <>
            {Icon ? <Icon aria-hidden="true" size={14} /> : null}
            {label}
          </>
        );
        const on = value === id ? "" : undefined;
        return onChange ? (
          <button
            aria-pressed={value === id}
            data-on={on}
            data-tab={id}
            key={id}
            onClick={() => {
              playClick();
              onChange(id);
            }}
            type="button"
          >
            {content}
          </button>
        ) : (
          <span data-on={on} key={id}>
            {content}
          </span>
        );
      })}
    </div>
  );
}
