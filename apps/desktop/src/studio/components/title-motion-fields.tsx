// Where the selected title sits, its size and opacity, and how it comes in
// and goes out. Every change is one undo step; a slider drag is one too.

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { SliderField } from "@/studio/components/SliderField";
import { FieldGroup } from "@/studio/components/title-style-fields";
import { formatPercent } from "@/studio/lib/format";
import {
  ANIMATION_TYPES,
  ANIMATION_WORDS,
  TITLE_LIMITS,
} from "@/studio/presets/title-style";
import {
  type ClipTransform,
  DEFAULT_TRANSFORM,
  type ItemAnimation,
  type ItemAnimationType,
  type TextItem,
} from "@/studio/types";

export type TitleItemPatch = (
  recipe: (item: TextItem) => TextItem,
  label: string
) => void;

interface TitleMotionFieldsProps {
  item: TextItem;
  onChange: TitleItemPatch;
}

const NONE = "none";
const DEFAULT_ANIMATION_MS = 400;
const SCALE_RANGE = { min: 0.25, max: 4 };

const formatSeconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`;
const formatTimes = (value: number) => `${value.toFixed(2)}x`;

const AnimationField = ({
  label,
  animation,
  onChange,
}: {
  label: string;
  animation: ItemAnimation | undefined;
  onChange: (animation: ItemAnimation | undefined, label: string) => void;
}) => (
  <>
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-muted-foreground text-xs">{label}</span>
      <Select
        onValueChange={(value) => {
          if (value === NONE) {
            onChange(undefined, `${label}: none`);
            return;
          }
          const type = ANIMATION_TYPES.find((candidate) => candidate === value);
          if (type) {
            onChange(
              {
                type,
                durationMs: animation?.durationMs ?? DEFAULT_ANIMATION_MS,
              },
              `${label}: ${ANIMATION_WORDS[type]}`
            );
          }
        }}
        value={animation?.type ?? NONE}
      >
        <SelectTrigger aria-label={label} className="h-8 w-full text-xs">
          <SelectValue>
            {animation ? ANIMATION_WORDS[animation.type] : "None"}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>None</SelectItem>
          {ANIMATION_TYPES.map((type: ItemAnimationType) => (
            <SelectItem key={type} value={type}>
              {ANIMATION_WORDS[type]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
    {animation ? (
      <SliderField
        format={formatSeconds}
        historyLabel={`${label} length`}
        label={`${label} length`}
        max={TITLE_LIMITS.animationMs.max}
        min={TITLE_LIMITS.animationMs.min}
        onChange={(durationMs) =>
          onChange({ ...animation, durationMs }, `${label} length`)
        }
        step={50}
        value={animation.durationMs}
      />
    ) : null}
  </>
);

const withTransform = (
  item: TextItem,
  patch: Partial<ClipTransform>
): TextItem => ({
  ...item,
  transform: { ...(item.transform ?? DEFAULT_TRANSFORM), ...patch },
});

const withAnimation = (
  item: TextItem,
  key: "animationIn" | "animationOut",
  animation: ItemAnimation | undefined
): TextItem => {
  const { [key]: _old, ...rest } = item;
  return animation ? { ...rest, [key]: animation } : rest;
};

/** Position, size, opacity and the entry and exit animations. */
export const TitleMotionFields = ({
  item,
  onChange,
}: TitleMotionFieldsProps) => {
  const transform = item.transform ?? DEFAULT_TRANSFORM;
  const setTransform = (patch: Partial<ClipTransform>, label: string) =>
    onChange((current) => withTransform(current, patch), label);
  return (
    <>
      <FieldGroup title="Position">
        <SliderField
          format={formatPercent}
          historyLabel="Move title"
          label="Across"
          max={1}
          min={0}
          onChange={(x) => setTransform({ x }, "Move title")}
          step={0.005}
          value={transform.x}
        />
        <SliderField
          format={formatPercent}
          historyLabel="Move title"
          label="Down"
          max={1}
          min={0}
          onChange={(y) => setTransform({ y }, "Move title")}
          step={0.005}
          value={transform.y}
        />
        <SliderField
          format={formatTimes}
          historyLabel="Title scale"
          label="Scale"
          max={SCALE_RANGE.max}
          min={SCALE_RANGE.min}
          onChange={(scale) => setTransform({ scale }, "Title scale")}
          step={0.05}
          value={Math.min(
            SCALE_RANGE.max,
            Math.max(SCALE_RANGE.min, transform.scale)
          )}
        />
        <SliderField
          format={formatPercent}
          historyLabel="Title opacity"
          label="Opacity"
          max={1}
          min={0}
          onChange={(opacity) => setTransform({ opacity }, "Title opacity")}
          step={0.05}
          value={transform.opacity}
        />
      </FieldGroup>
      <FieldGroup title="Animation">
        <AnimationField
          animation={item.animationIn}
          label="Entry"
          onChange={(animation, label) =>
            onChange(
              (current) => withAnimation(current, "animationIn", animation),
              label
            )
          }
        />
        <AnimationField
          animation={item.animationOut}
          label="Exit"
          onChange={(animation, label) =>
            onChange(
              (current) => withAnimation(current, "animationOut", animation),
              label
            )
          }
        />
      </FieldGroup>
    </>
  );
};
