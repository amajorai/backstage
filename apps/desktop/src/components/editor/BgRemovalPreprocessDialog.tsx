import { Wand2 } from "lucide-react";
import { useEffect, useState } from "react";
import {
  type ColorBackgroundCopy,
  ColorBackgroundDialog,
  type PresetColor,
} from "@/components/editor/color-background-dialog";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

interface BgRemovalPreprocessDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (color: string, prompt: string) => void;
}

const PRESET_COLORS: PresetColor[] = [
  { color: "#00ff00", label: "Green Screen" },
  { color: "#ffffff", label: "White" },
  { color: "#000000", label: "Black" },
  { color: "#374151", label: "Dark Grey" },
  { color: "#6b7280", label: "Grey" },
  { color: "#f3f4f6", label: "Light Grey" },
  { color: "#ef4444", label: "Red" },
  { color: "#3b82f6", label: "Blue" },
  { color: "#8b5cf6", label: "Purple" },
];

const COPY: ColorBackgroundCopy = {
  title: "Remove Background",
  titleIcon: <Wand2 className="size-4" />,
  description:
    "Pre-processing is on. Gemini first replaces the background with a flat color (and applies any instructions you add), then the local model cuts out the subject for a clean edge.",
  presetsLabel: "Background color",
  instructionsLabel: "Instructions (optional)",
  instructionsHint:
    'Tell Gemini what else to change before removal, e.g. "also remove the chair" or "keep only the person"',
  confirmLabel: "Remove Background",
};

/** Gemini background fill before local removal; starts from the settings color. */
export function BgRemovalPreprocessDialog({
  open,
  onOpenChange,
  onConfirm,
}: BgRemovalPreprocessDialogProps) {
  const defaultColor = useAppSettingsStore(
    (state) => state.bgRemovalGeminiColor
  );
  const [color, setColor] = useState(defaultColor);
  const [prompt, setPrompt] = useState("");

  // Reset to the configured default color and an empty prompt each time the
  // dialog opens so a previous run does not leak into the next one.
  useEffect(() => {
    if (open) {
      setColor(defaultColor);
      setPrompt("");
    }
  }, [open, defaultColor]);

  return (
    <ColorBackgroundDialog
      color={color}
      copy={COPY}
      onColorChange={setColor}
      onConfirm={() => onConfirm(color, prompt.trim())}
      onOpenChange={onOpenChange}
      onPromptChange={setPrompt}
      open={open}
      presets={PRESET_COLORS}
      prompt={prompt}
    />
  );
}
