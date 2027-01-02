// Updates a style from the videos of its collection. Asks first when the
// user set parts of it by hand.

import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { toast } from "@yusufceng1z/ding-react";
import { useState } from "react";
import { runPresetTask } from "@/components/presets/run-preset-task";
import {
  click as playClick,
  dialogOpen as playDialogOpen,
  success as playSuccess,
} from "@/lib/sounds";
import { changedParts, refineStyle } from "@/studio/presets/edit-style/refine";
import type { EditStyle } from "@/studio/presets/edit-style/types";
import { PART_TITLES } from "@/studio/references/components/style-words";
import { joinWords } from "@/studio/references/findings";
import {
  type FreshStyle,
  freshStyleOf,
  refinedWords,
} from "@/studio/references/refine-style";

interface StyleUpdateOptions {
  name: string;
  style: EditStyle;
  onChange: (recipe: (style: EditStyle) => EditStyle) => void;
}

/** `start` updates the style, or opens `dialog` when there is a question. */
export const useStyleUpdate = ({
  name,
  style,
  onChange,
}: StyleUpdateOptions) => {
  const [asking, setAsking] = useState<FreshStyle | null>(null);

  const apply = ({ style: fresh, videos }: FreshStyle, replace: boolean) => {
    const how = { replaceChanged: replace };
    const words = refinedWords(refineStyle(style, fresh, how), videos);
    onChange((now) => refineStyle(now, fresh, how).style);
    playSuccess();
    toast.success(words.title, { description: words.description });
  };

  const start = () =>
    runPresetTask(async () => {
      const fresh = await freshStyleOf(style.collectionId);
      if (changedParts(style).some((part) => fresh.style[part])) {
        playDialogOpen();
        setAsking(fresh);
      } else {
        apply(fresh, false);
      }
    }, "The style could not be updated");

  const answer = (replace: boolean) => {
    playClick();
    if (asking) {
      apply(asking, replace);
    }
    setAsking(null);
  };

  const yours = changedParts(style)
    .filter((part) => asking?.style[part])
    .map((part) => PART_TITLES[part].toLowerCase());

  const dialog = (
    <Credenza
      onOpenChange={(open) => {
        if (!open) {
          setAsking(null);
        }
      }}
      open={asking !== null}
    >
      <CredenzaContent>
        <CredenzaHeader>
          <CredenzaTitle>{`Update "${name}"?`}</CredenzaTitle>
          <CredenzaDescription>
            {`You set the ${joinWords(yours)} of this style yourself. Keep that and update the rest, or take everything from the videos.`}
          </CredenzaDescription>
        </CredenzaHeader>
        <CredenzaFooter>
          <Button onClick={() => answer(true)} variant="ghost">
            Take everything
          </Button>
          <Button onClick={() => answer(false)}>Keep my changes</Button>
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );

  return { start, dialog };
};
