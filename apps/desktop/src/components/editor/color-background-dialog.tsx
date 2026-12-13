import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaContent,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { Textarea } from "@repo/ui/textarea";
import type { ReactNode } from "react";
import { ColorField } from "@/components/editor/fields/color-field";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";

export interface PresetColor {
  color: string;
  label: string;
}

/** The words that differ between the dialogs built on this one. */
export interface ColorBackgroundCopy {
  title: string;
  titleIcon?: ReactNode;
  description: string;
  presetsLabel: string;
  instructionsLabel: string;
  instructionsHint: string;
  confirmLabel: string;
}

interface ColorBackgroundDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  copy: ColorBackgroundCopy;
  presets: PresetColor[];
  color: string;
  onColorChange: (color: string) => void;
  prompt: string;
  onPromptChange: (prompt: string) => void;
  onConfirm: () => void;
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <p className="font-medium text-xs">{label}</p>
      {children}
    </div>
  );
}

/**
 * A dialog that asks Gemini to fill the background with one color: preset
 * swatches, a custom color, optional instructions, cancel and confirm.
 */
export function ColorBackgroundDialog({
  open,
  onOpenChange,
  copy,
  presets,
  color,
  onColorChange,
  prompt,
  onPromptChange,
  onConfirm,
}: ColorBackgroundDialogProps) {
  return (
    <Credenza onOpenChange={onOpenChange} open={open}>
      <CredenzaContent className="sm:max-w-sm">
        <CredenzaHeader>
          <CredenzaTitle
            className={copy.titleIcon ? "flex items-center gap-2" : undefined}
          >
            {copy.titleIcon}
            {copy.title}
          </CredenzaTitle>
        </CredenzaHeader>

        <div className="space-y-4 py-2">
          <p className="text-muted-foreground text-sm">{copy.description}</p>

          <Section label={copy.presetsLabel}>
            <div className="flex flex-wrap gap-2">
              {presets.map((preset) => (
                <button
                  className={cn(
                    "h-7 w-7 rounded-md border-2 transition-transform hover:scale-110",
                    color === preset.color
                      ? "border-primary"
                      : "border-transparent"
                  )}
                  key={preset.color}
                  onClick={() => {
                    sounds.click();
                    onColorChange(preset.color);
                  }}
                  style={{ background: preset.color }}
                  title={preset.label}
                  type="button"
                />
              ))}
            </div>
          </Section>

          <Section label="Custom color">
            <ColorField
              onChange={onColorChange}
              swatchClassName="shrink-0"
              textClassName="font-mono text-xs"
              triggerClassName="w-full justify-start gap-2 px-2 font-normal"
              value={color}
            />
          </Section>

          <Section label={copy.instructionsLabel}>
            <p className="text-muted-foreground text-xs">
              {copy.instructionsHint}
            </p>
            <Textarea
              className="resize-none text-sm"
              onChange={(e) => onPromptChange(e.target.value)}
              placeholder="Optional: leave blank to just replace the background"
              rows={3}
              value={prompt}
            />
          </Section>
        </div>

        <CredenzaFooter>
          <Button
            onClick={() => {
              sounds.click();
              onOpenChange(false);
            }}
            variant="ghost"
          >
            Cancel
          </Button>
          <Button
            onClick={() => {
              sounds.success();
              onConfirm();
            }}
          >
            {copy.confirmLabel}
          </Button>
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
}
