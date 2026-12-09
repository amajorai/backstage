import { Button } from "@repo/ui/button";
import { Crop, Pencil, RotateCcw, Scissors } from "lucide-react";
import { selectionCounts } from "@/studio/ai/word-edits";
import type { TranscriptCommands } from "@/studio/components/use-transcript-commands";

interface TranscriptEditBarProps {
  bounds: [number, number] | null;
  kept: readonly boolean[];
  busy: boolean;
  commands: TranscriptCommands;
  onEdit: (index: number) => void;
}

const words = (count: number): string =>
  `${count} ${count === 1 ? "word" : "words"}`;

/** What can be done with the selected words: cut, restore, keep only, correct. */
export const TranscriptEditBar = ({
  bounds,
  kept,
  busy,
  commands,
  onEdit,
}: TranscriptEditBarProps) => {
  const counts = bounds
    ? selectionCounts(kept, bounds[0], bounds[1])
    : { kept: 0, cut: 0 };
  const single = bounds !== null && bounds[0] === bounds[1];
  return (
    <div className="grid grid-cols-2 gap-2">
      <Button
        disabled={busy || counts.kept === 0}
        onClick={commands.cut}
        size="sm"
        variant="secondary"
      >
        <Scissors />
        {counts.kept > 0 ? `Cut ${words(counts.kept)}` : "Cut"}
      </Button>
      <Button
        disabled={busy || counts.cut === 0}
        onClick={commands.restore}
        size="sm"
        variant="secondary"
      >
        <RotateCcw />
        {counts.cut > 0 ? `Restore ${words(counts.cut)}` : "Restore"}
      </Button>
      <Button
        disabled={busy || counts.kept === 0}
        onClick={commands.keepOnly}
        size="sm"
        title="Cut everything of the recording before and after the selected words"
        variant="secondary"
      >
        <Crop />
        Keep only these
      </Button>
      <Button
        disabled={busy || !single}
        onClick={() => bounds && onEdit(bounds[0])}
        size="sm"
        title="Correct what the word says in the transcript and the captions"
        variant="secondary"
      >
        <Pencil />
        Correct word
      </Button>
    </div>
  );
};
