import { HUD_ENTER, Pill, TextButton } from "@/capture/hud/hud-ui";
import { cn } from "@/lib/utils";
import { STUDIO_ACCENT } from "@/studio/components/studio-theme";
import { hudHide } from "@/studio/lib/capture-native";

/**
 * In place of a toolbar that could not be drawn. The recorder runs in the
 * main window, so a running recording goes on.
 */
export const ToolbarFailed = ({ onRetry }: { onRetry: () => void }) => (
  <div
    className={cn(
      "fixed inset-x-0 bottom-0 flex justify-center p-3 pb-5 font-sans",
      STUDIO_ACCENT
    )}
  >
    <div className={HUD_ENTER} role="alert">
      <Pill className="gap-2 pl-4" label="Capture toolbar">
        <span className="text-[13px]">The toolbar has a problem.</span>
        <TextButton onClick={onRetry}>Try again</TextButton>
        <TextButton
          onClick={() => {
            hudHide().catch(() => undefined);
          }}
        >
          Hide
        </TextButton>
      </Pill>
    </div>
  </div>
);
