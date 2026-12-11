import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { SliderField } from "@/studio/components/SliderField";
import { transitionRoom } from "@/studio/lib/editing/main-track";
import {
  TRANSITION_LABELS,
  TRANSITION_TYPES,
} from "@/studio/lib/transition-look";
import { useVideoEditorStore } from "@/studio/stores/video-editor-store";
import {
  type Clip,
  DEFAULT_TRANSITION_MS,
  MIN_TRANSITION_MS,
  type TransitionType,
} from "@/studio/types";

const NONE = "none";

const isTransitionType = (value: string): value is TransitionType =>
  (TRANSITION_TYPES as readonly string[]).includes(value);

const formatSeconds = (ms: number): string => `${(ms / 1000).toFixed(2)} s`;

interface TransitionFieldProps {
  clips: readonly Clip[];
  /** Index of the clip the transition leads into. Never the first clip. */
  index: number;
}

/** The transition from the clip before into this one: its look and length. */
export const TransitionField = ({ clips, index }: TransitionFieldProps) => {
  const store = useVideoEditorStore();
  const clip = clips[index];
  const room = transitionRoom(clips, index);
  if (!clip || room < MIN_TRANSITION_MS) {
    return (
      <p className="text-muted-foreground text-xs">
        This clip or the one before it is too short for a transition.
      </p>
    );
  }

  const transition = clip.transitionIn ?? null;
  const { setClipTransition } = store.getState();

  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-muted-foreground text-xs">Transition in</span>
        <Select
          onValueChange={(value) => {
            if (value === NONE) {
              setClipTransition(clip.id, null);
            } else if (typeof value === "string" && isTransitionType(value)) {
              setClipTransition(clip.id, {
                type: value,
                durationMs:
                  transition?.durationMs ??
                  Math.min(DEFAULT_TRANSITION_MS, room),
              });
            }
          }}
          value={transition?.type ?? NONE}
        >
          <SelectTrigger
            aria-label="Transition in"
            className="h-8 w-full text-xs"
          >
            <SelectValue>
              {transition ? TRANSITION_LABELS[transition.type] : "None (cut)"}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>None (cut)</SelectItem>
            {TRANSITION_TYPES.map((type) => (
              <SelectItem key={type} value={type}>
                {TRANSITION_LABELS[type]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {transition ? (
        <SliderField
          format={formatSeconds}
          historyLabel="Change transition"
          label="Transition length"
          max={room}
          min={MIN_TRANSITION_MS}
          onChange={(durationMs) =>
            setClipTransition(clip.id, { ...transition, durationMs })
          }
          step={50}
          value={Math.min(transition.durationMs, room)}
        />
      ) : null}
    </div>
  );
};
