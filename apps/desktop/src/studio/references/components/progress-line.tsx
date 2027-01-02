interface ProgressLineProps {
  label: string;
  /** 0 to 1. */
  fraction: number;
}

/** A thin bar with how far a video is. */
export const ProgressLine = ({ label, fraction }: ProgressLineProps) => (
  <div
    aria-label={label}
    aria-valuemax={100}
    aria-valuemin={0}
    aria-valuenow={Math.round(fraction * 100)}
    className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
    role="progressbar"
  >
    <div
      className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none"
      style={{ width: `${Math.round(fraction * 100)}%` }}
    />
  </div>
);
