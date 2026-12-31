import { cn } from "@/lib/utils";
import type { RecorderState } from "@/studio/stores/recorder-store/types";

interface CaptureLostNoticeProps
  extends Pick<RecorderState, "phase" | "status"> {
  /** Above the recording bar at the bottom centre of the window. */
  floating: boolean;
}

/**
 * Says in words that the screen capture ended on its own and why. The bar
 * alone would only show "Paused", as if the user had paused the take.
 */
export const CaptureLostNotice = ({
  phase,
  status,
  floating,
}: CaptureLostNoticeProps) =>
  phase === "paused" && status?.captureLost ? (
    <div
      className={cn(
        "w-max max-w-[min(26rem,90vw)] text-pretty rounded-xl bg-popover px-3 py-2 text-[13px] text-popover-foreground shadow-[0_12px_32px_-8px_rgb(0_0_0/0.45)] ring-1 ring-foreground/10",
        floating && "fixed bottom-[5.5rem] left-1/2 z-50 -translate-x-1/2"
      )}
      role="alert"
    >
      <p className="font-semibold">Capture stopped</p>
      <p>{status.captureLost}</p>
    </div>
  ) : null;
