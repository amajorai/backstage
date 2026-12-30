// Settings > Capture: whether Backstage goes on without a window, so its
// shortcuts work, and which display it records.

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { useEffect, useState } from "react";
import { displayLabel } from "@/capture/hud/hud-model";
import { subscribe } from "@/capture/protocol";
import {
  CaptureRow,
  SwitchRow,
  saveCapture,
} from "@/components/settings/capture-settings-parts";
import { messageOf } from "@/lib/error-message";
import { click as playClick } from "@/lib/sounds";
import {
  type CaptureSettingsReport,
  type DisplayChoice,
  displayChoiceGet,
  displayChoiceSet,
  onDisplayChoice,
} from "@/studio/lib/capture-native";
import { type CaptureDisplay, listDisplays } from "@/studio/lib/native";
import { isMacPlatform } from "@/studio/recorder/recorder-hotkeys";

/** `<Select>` value of "the display under the pointer"; never a display id. */
const UNDER_POINTER = "display:pointer";

/** The same switch as General, "Launch at startup". */
const StartAtSignIn = ({ place }: { place: string }) => {
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    import("@tauri-apps/plugin-autostart")
      .then(({ isEnabled }) => isEnabled())
      .then(setOn)
      .catch(() => setOn(false));
  }, []);

  const change = async (next: boolean): Promise<void> => {
    setError(null);
    try {
      const { enable, disable } = await import("@tauri-apps/plugin-autostart");
      await (next ? enable() : disable());
      setOn(next);
    } catch (reason) {
      setError(`Launch at startup was not changed. ${messageOf(reason)}`);
    }
  };

  return (
    <>
      <SwitchRow
        checked={on ?? false}
        description={`Start in the ${place} when you sign in to your computer, so the shortcuts work at once.`}
        disabled={on === null}
        onChange={(next) => {
          change(next).catch(() => undefined);
        }}
        title="Launch at startup"
      />
      {error ? (
        <p className="px-2 text-destructive text-xs" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
};

export const CaptureBackgroundSettings = ({
  report,
  saving,
}: {
  report: CaptureSettingsReport;
  saving: boolean;
}) => {
  const place = isMacPlatform() ? "menu bar" : "tray";
  return (
    <>
      {report.tray ? (
        <>
          <SwitchRow
            checked={report.settings.keepInTray}
            description={`Closing the window leaves Backstage in the ${place}, so the shortcuts go on working. Off, closing the window quits.`}
            disabled={saving}
            onChange={(keepInTray) => saveCapture({ keepInTray })}
            title={`Stay in the ${place}`}
          />
          <StartAtSignIn place={place} />
        </>
      ) : null}
      <p className="px-2 text-muted-foreground text-xs leading-snug">
        After you quit Backstage, nothing listens any more. The shortcuts do
        nothing until you open it again.
      </p>
    </>
  );
};

/** Which display recordings take. Hidden with one display and no choice made. */
export const CaptureDisplaySetting = () => {
  const [displays, setDisplays] = useState<CaptureDisplay[]>([]);
  const [choice, setChoice] = useState<DisplayChoice | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    Promise.all([listDisplays(), displayChoiceGet()])
      .then(([list, now]) => {
        if (current) {
          setDisplays(list);
          setChoice(now);
        }
      })
      .catch((reason: unknown) => {
        if (current) {
          setError(`The displays could not be read. ${messageOf(reason)}`);
        }
      });
    // The toolbar and the tray menu change it too.
    const stop = subscribe(onDisplayChoice(setChoice));
    return () => {
      current = false;
      stop();
    };
  }, []);

  const choose = async (displayId: string | null): Promise<void> => {
    setError(null);
    try {
      setChoice(await displayChoiceSet(displayId));
    } catch (reason) {
      setError(`The display was not changed. ${messageOf(reason)}`);
    }
  };

  const problem = error ? (
    <p className="mt-2 text-destructive text-xs" role="alert">
      {error}
    </p>
  ) : null;

  if (!choice) {
    return problem;
  }
  if (displays.length < 2 && choice.chosen === null) {
    return null;
  }

  const index = displays.findIndex((display) => display.id === choice.chosen);
  const chosen = displays[index];
  const value = chosen ? chosen.id : UNDER_POINTER;

  return (
    <CaptureRow
      below={problem}
      description={
        choice.unplugged
          ? "The display you chose is not connected. Until it is back, recordings take the one under the pointer."
          : "For recordings of a display or an area."
      }
      title="Display to record"
    >
      <Select
        onValueChange={(next) => {
          playClick();
          choose(next === UNDER_POINTER ? null : (next as string)).catch(
            () => undefined
          );
        }}
        value={value}
      >
        <SelectTrigger
          aria-label="Display to record"
          className="w-64 max-w-full"
          size="sm"
        >
          <SelectValue>
            {chosen ? displayLabel(chosen, index) : "Under the pointer"}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={UNDER_POINTER}>Under the pointer</SelectItem>
          {displays.map((display, position) => (
            <SelectItem key={display.id} value={display.id}>
              {displayLabel(display, position)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </CaptureRow>
  );
};
