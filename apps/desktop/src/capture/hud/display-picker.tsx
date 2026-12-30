import { Check, Loader2, Monitor, MousePointer2 } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { HUD_ENTER } from "@/capture/hud/hud-ui";
import { messageOf } from "@/lib/error-message";
import { cn } from "@/lib/utils";
import {
  type DisplayChoice,
  type DisplayPreview,
  displayPreviews,
} from "@/studio/lib/capture-native";

interface DisplayPickerProps {
  choice: DisplayChoice | null;
  /** null is the display under the pointer. */
  onChoose: (displayId: string | null) => void;
}

const Tile = ({
  title,
  detail,
  picture,
  chosen,
  onClick,
}: {
  title: string;
  detail: string;
  picture: ReactNode;
  chosen: boolean;
  onClick: () => void;
}) => (
  <button
    aria-pressed={chosen}
    className={cn(
      "flex w-40 flex-col gap-1.5 rounded-xl p-1.5 text-left outline-none transition-colors duration-100 hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring/60",
      chosen && "bg-foreground/12"
    )}
    onClick={onClick}
    type="button"
  >
    <span className="flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg bg-foreground/[0.06] text-muted-foreground [&_svg]:size-6">
      {picture}
    </span>
    <span className="flex items-center gap-1.5 px-1 font-medium text-[13px]">
      <span className="truncate" title={title}>
        {title}
      </span>
      {chosen ? (
        <Check aria-hidden="true" className="ml-auto size-4 shrink-0" />
      ) : null}
    </span>
    <span className="px-1 pb-0.5 text-[12px] text-muted-foreground tabular-nums">
      {detail}
    </span>
  </button>
);

/**
 * The card above the toolbar that picks the display to record: each one with
 * a small picture of what is on it, its name and its size.
 */
export const DisplayPicker = ({ choice, onChoose }: DisplayPickerProps) => {
  const [previews, setPreviews] = useState<DisplayPreview[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    displayPreviews()
      .then((list) => {
        if (current) {
          setPreviews(list);
        }
      })
      .catch((reason: unknown) => {
        if (current) {
          setError(`The displays could not be read. ${messageOf(reason)}`);
        }
      });
    return () => {
      current = false;
    };
  }, []);

  const chosen = choice?.unplugged ? null : (choice?.chosen ?? null);

  return (
    <fieldset
      aria-label="Display to record"
      className={cn(
        "flex max-w-[44rem] select-none flex-wrap justify-center gap-1 rounded-2xl bg-popover p-1.5 text-popover-foreground shadow-[0_10px_24px_-10px_rgb(0_0_0/0.7)] ring-1 ring-foreground/10",
        HUD_ENTER
      )}
    >
      <Tile
        chosen={chosen === null}
        detail="Follows the mouse"
        onClick={() => onChoose(null)}
        picture={<MousePointer2 aria-hidden="true" />}
        title="Under the pointer"
      />
      {previews?.map((display) => (
        <Tile
          chosen={display.id === chosen}
          detail={`${display.width} × ${display.height}`}
          key={display.id}
          onClick={() => onChoose(display.id)}
          picture={
            display.dataUrl ? (
              // biome-ignore lint/performance/noImgElement: a local picture of the display, in a Vite app with no image optimiser.
              <img
                alt=""
                className="size-full object-contain"
                height={90}
                src={display.dataUrl}
                width={160}
              />
            ) : (
              <Monitor aria-hidden="true" />
            )
          }
          title={display.name}
        />
      ))}
      {previews || error ? null : (
        <output className="flex w-40 items-center justify-center gap-2 text-[13px] text-muted-foreground">
          <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          Reading displays
        </output>
      )}
      {error ? (
        <p className="w-40 self-center px-2 text-[12px]" role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
};
