// A style for a picture the AI makes: choose it, and read the words that go
// to the AI with the prompt. Nothing else of a style or its videos is sent.

import { thumbnailPrompt } from "@/studio/presets/edit-style/thumbnail-prompt";
import { ChoiceField } from "@/studio/references/components/choice-field";
import {
  NO_STYLE,
  type ThumbnailStyleChoice,
} from "@/studio/references/components/use-thumbnail-styles";

/** Nothing is shown while no style has a thumbnail part. */
export const ThumbnailPromptSection = ({
  choice: { styles, chosen, choose },
}: {
  choice: ThumbnailStyleChoice;
}) =>
  styles.length === 0 ? null : (
    <div className="flex flex-col gap-2">
      <ChoiceField
        label="Thumbnail style"
        onChange={choose}
        options={[
          { value: NO_STYLE, label: "None" },
          ...styles.map(({ id, name }) => ({ value: id, label: name })),
        ]}
        value={chosen?.id ?? NO_STYLE}
      />
      {chosen ? (
        <p className="text-muted-foreground text-xs">
          Sent with your prompt, and nothing else of the style or its videos:
          {` "${thumbnailPrompt(chosen.rule)}"`}
        </p>
      ) : null}
    </div>
  );
