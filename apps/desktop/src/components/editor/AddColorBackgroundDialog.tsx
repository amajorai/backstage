import { useState } from "react";
import {
  type ColorBackgroundCopy,
  ColorBackgroundDialog,
  type PresetColor,
} from "@/components/editor/color-background-dialog";

interface AddColorBackgroundDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (color: string, extraPrompt: string) => void;
  isProcessing: boolean;
}

const PRESET_COLORS: PresetColor[] = [
  { color: "#ffffff", label: "White" },
  { color: "#000000", label: "Black" },
  { color: "#1a1a2e", label: "Dark Navy" },
  { color: "#374151", label: "Dark Grey" },
  { color: "#6b7280", label: "Grey" },
  { color: "#f3f4f6", label: "Light Grey" },
  { color: "#ef4444", label: "Red" },
  { color: "#f97316", label: "Orange" },
  { color: "#eab308", label: "Yellow" },
  { color: "#22c55e", label: "Green" },
  { color: "#3b82f6", label: "Blue" },
  { color: "#8b5cf6", label: "Purple" },
];

const COPY: ColorBackgroundCopy = {
  title: "Add Color Background",
  description:
    "Gemini will fill the background behind the subject with your chosen color.",
  presetsLabel: "Presets",
  instructionsLabel: "Additional instructions",
  instructionsHint:
    'Tell Gemini what else to remove or change, e.g. "also remove the chair" or "keep only the person"',
  confirmLabel: "Add Background",
};

/** Fills the background with a color; keeps the last color between opens. */
export function AddColorBackgroundDialog({
  open,
  onOpenChange,
  onConfirm,
}: AddColorBackgroundDialogProps) {
  const [color, setColor] = useState("#ffffff");
  const [extraPrompt, setExtraPrompt] = useState("");

  return (
    <ColorBackgroundDialog
      color={color}
      copy={COPY}
      onColorChange={setColor}
      onConfirm={() => onConfirm(color, extraPrompt)}
      onOpenChange={onOpenChange}
      onPromptChange={setExtraPrompt}
      open={open}
      presets={PRESET_COLORS}
      prompt={extraPrompt}
    />
  );
}
