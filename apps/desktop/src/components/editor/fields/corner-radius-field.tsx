import { Button } from "@repo/ui/button";
import { Input } from "@repo/ui/input";
import { Slider } from "@repo/ui/slider";
import { Link, Unlink } from "lucide-react";
import { useState } from "react";
import * as sounds from "@/lib/sounds";
import {
  CORNER_LABELS,
  type CornerRadius,
  isUniformRadius,
  toRadii,
  withCornerRadius,
} from "./corner-radius";
import { FIELD_TEXT_CLASS, FieldHeader } from "./field-rows";

interface CornerRadiusFieldProps {
  cornerRadius: CornerRadius;
  onChange: (cornerRadius: CornerRadius) => void;
  /** Label left of the value; without it the value and link button sit alone. */
  label?: string;
}

/**
 * Corner radius editor: one slider while the corners are linked, four number
 * inputs while they are not. Linking again sets every corner to the first.
 */
export function CornerRadiusField({
  cornerRadius,
  onChange,
  label,
}: CornerRadiusFieldProps) {
  const [linked, setLinked] = useState(() => isUniformRadius(cornerRadius));
  const radii = toRadii(cornerRadius);

  const toggleLinked = () => {
    sounds.click();
    if (!linked) {
      onChange(radii[0]);
    }
    setLinked(!linked);
  };

  const status = (
    <>
      <span className={FIELD_TEXT_CLASS}>
        {linked ? `${radii[0]}px` : "Mixed"}
      </span>
      <Button
        className="size-6"
        onClick={toggleLinked}
        size="icon"
        title={linked ? "Unlink corners" : "Link corners"}
        variant="ghost"
      >
        {linked ? <Link className="size-3" /> : <Unlink className="size-3" />}
      </Button>
    </>
  );

  const control = linked ? (
    <Slider
      max={100}
      min={0}
      onValueChange={(next) => onChange(next[0])}
      step={1}
      value={[radii[0]]}
    />
  ) : (
    <div className="grid grid-cols-4 gap-1">
      {CORNER_LABELS.map((corner, index) => (
        <div className="flex flex-col items-center gap-1" key={corner}>
          <Input
            className="h-8 w-full px-1 text-center text-xs"
            max={100}
            min={0}
            onChange={(event) =>
              onChange(
                withCornerRadius(
                  cornerRadius,
                  index,
                  Number(event.target.value) || 0
                )
              )
            }
            type="number"
            value={radii[index]}
          />
          <span className="text-[10px] text-muted-foreground">{corner}</span>
        </div>
      ))}
    </div>
  );

  if (label) {
    return (
      <div>
        <FieldHeader label={label}>
          <div className="flex items-center gap-2">{status}</div>
        </FieldHeader>
        {control}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">{status}</div>
      {control}
    </div>
  );
}
