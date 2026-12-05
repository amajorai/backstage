// Building blocks of the capture toolbar, in the recording bar's look: a
// solid dark pill, round ghost icon buttons, thin dividers. Plain elements
// and lucide icons only, so the capture page stays small.

import { ChevronDown } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Short state changes; speed is the point of this toolbar. */
export const HUD_ENTER = "fade-in zoom-in-95 animate-in duration-100";

/** The solid dark pill every toolbar face sits in. */
export const Pill = ({
  children,
  className,
  label,
}: {
  children: ReactNode;
  className?: string;
  label: string;
}) => (
  <div
    aria-label={label}
    className={cn(
      "flex h-14 select-none items-center gap-1 rounded-full bg-popover px-2 text-popover-foreground shadow-[0_10px_24px_-10px_rgb(0_0_0/0.7)] ring-1 ring-foreground/10",
      className
    )}
    role="toolbar"
  >
    {children}
  </div>
);

export const Divider = () => (
  <span
    aria-hidden="true"
    className="mx-1 h-6 w-px shrink-0 bg-foreground/10"
  />
);

/** "Pause (Alt+Shift+P)", or the label alone without a shortcut. */
export const withShortcut = (label: string, shortcut: string): string =>
  shortcut ? `${label} (${shortcut})` : label;

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  shortcut?: string;
  tone?: "default" | "danger" | "muted";
  active?: boolean;
};

/** A round ghost button with an icon; the label is its name and tooltip. */
export const IconButton = ({
  label,
  shortcut = "",
  tone = "default",
  active = false,
  className,
  children,
  ...props
}: IconButtonProps) => (
  <button
    aria-label={label}
    className={cn(
      "flex size-9 shrink-0 items-center justify-center rounded-full outline-none transition-colors duration-100 focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-[18px]",
      tone === "default" &&
        "text-foreground/85 hover:bg-foreground/10 hover:text-foreground",
      tone === "muted" &&
        "text-muted-foreground hover:bg-foreground/10 hover:text-foreground",
      tone === "danger" &&
        "text-muted-foreground hover:bg-red-500/15 hover:text-red-400",
      active && "bg-foreground/12 text-foreground",
      className
    )}
    title={withShortcut(label, shortcut)}
    type="button"
    {...props}
  >
    {children}
  </button>
);

/** A text button inside a pill or card (Cancel, Keep recording, Copy). */
export const TextButton = ({
  className,
  children,
  tone = "default",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: "default" | "danger" | "primary";
}) => (
  <button
    className={cn(
      "flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 font-medium text-[13px] outline-none transition-colors duration-100 focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4",
      tone === "default" && "bg-foreground/8 hover:bg-foreground/14",
      tone === "danger" && "bg-red-600 text-white hover:bg-red-700",
      tone === "primary" &&
        "bg-primary text-primary-foreground hover:bg-primary/85",
      className
    )}
    type="button"
    {...props}
  >
    {children}
  </button>
);

export interface ChipOption {
  value: string;
  label: string;
  /** Shown on the chip instead of `label`, which stays in the list. */
  short?: string;
}

/**
 * A compact picker: an icon and the chosen label, with a native `<select>`
 * laid over it. The native list opens outside the small HUD window, where a
 * web popup would be cut off.
 */
export const SelectChip = ({
  label,
  icon,
  value,
  options,
  onChange,
  dim = false,
  className,
}: {
  label: string;
  icon: ReactNode;
  value: string;
  options: readonly ChipOption[];
  onChange: (value: string) => void;
  /** Greyed out, for "off". */
  dim?: boolean;
  className?: string;
}) => {
  const chosen = options.find((option) => option.value === value);
  return (
    <span
      className={cn(
        "relative flex h-9 max-w-[10.5rem] shrink-0 items-center gap-1.5 rounded-full pr-2 pl-2.5 text-[13px] transition-colors duration-100 focus-within:ring-2 focus-within:ring-ring/60 hover:bg-foreground/10 [&_svg]:shrink-0",
        dim ? "text-muted-foreground" : "text-foreground/90",
        className
      )}
      title={`${label}: ${chosen?.label ?? ""}`}
    >
      <span aria-hidden="true" className="flex [&_svg]:size-[18px]">
        {icon}
      </span>
      <span aria-hidden="true" className="truncate">
        {chosen?.short ?? chosen?.label ?? ""}
      </span>
      <ChevronDown aria-hidden="true" className="size-3.5 opacity-60" />
      <select
        aria-label={label}
        className="absolute inset-0 cursor-default appearance-none rounded-full opacity-0"
        onChange={(event) => onChange(event.target.value)}
        value={value}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </span>
  );
};
