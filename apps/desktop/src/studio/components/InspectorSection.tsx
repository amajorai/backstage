import { type ReactNode, useId } from "react";

interface InspectorSectionProps {
  title: string;
  children: ReactNode;
  /** Controls placed at the right of the title. */
  actions?: ReactNode;
}

export const InspectorSection = ({
  title,
  children,
  actions,
}: InspectorSectionProps) => {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-3 border-border/70 border-b px-4 pt-5 pb-5 last:border-b-0"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-[13px] tracking-tight" id={headingId}>
          {title}
        </h3>
        {actions}
      </div>
      {children}
    </section>
  );
};
