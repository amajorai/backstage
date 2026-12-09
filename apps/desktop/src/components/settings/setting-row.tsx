import type { ReactNode } from "react";

/** One row of a settings page: title and description, control at the end. */
interface SettingRowProps {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  /** A logo shown before the title, for rows about another company's service. */
  icon?: ReactNode;
}

export function SettingRow({
  title,
  description,
  children,
  icon,
}: SettingRowProps) {
  return (
    // Label and control share a line while they fit; a wide control (two
    // inputs and a button) moves under the text instead of squeezing it.
    <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 rounded-xl bg-[var(--bs-glass-solid)] px-4 py-2.5">
      <div className="flex min-w-[min(14rem,100%)] flex-1 items-center">
        {icon ? <div className="mr-3 shrink-0">{icon}</div> : null}
        <div className="min-w-0 flex-1">
          <p className="font-medium text-sm">{title}</p>
          {description && (
            <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
              {description}
            </p>
          )}
        </div>
      </div>
      <div className="flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2">
        {children}
      </div>
    </div>
  );
}
