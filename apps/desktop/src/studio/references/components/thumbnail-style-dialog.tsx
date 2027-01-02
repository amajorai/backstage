// A style on the picture in the image editor: choose it, see what it would
// change, and apply it as one undo step. It is drawn and measured on this
// computer; nothing is sent.

import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { Spinner } from "@repo/ui/spinner";
import { toast } from "@yusufceng1z/ding-react";
import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import {
  errorMessage,
  runPresetTask,
} from "@/components/presets/run-preset-task";
import { click as playClick, success as playSuccess } from "@/lib/sounds";
import { useEditorStoreApi } from "@/stores/editor-store-context";
import type { EditorStore } from "@/stores/use-editor-store";
import {
  applyThumbnailPreview,
  previewThumbnailStyle,
  type ThumbnailPreview,
} from "@/studio/presets/edit-style/thumbnail-preview";
import type { ThumbnailChange } from "@/studio/presets/edit-style/thumbnail-text";
import type { ThumbnailRule } from "@/studio/presets/edit-style/types";
import { ChoiceField } from "@/studio/references/components/choice-field";
import {
  NO_STYLE,
  useThumbnailStyles,
} from "@/studio/references/components/use-thumbnail-styles";

/** What was found for a rule; another rule waits for its own. */
interface Seen {
  rule: ThumbnailRule;
  preview: ThumbnailPreview | null;
  problem: string | null;
}

const usePreview = (
  store: EditorStore,
  rule: ThumbnailRule | null
): Seen | null => {
  const [seen, setSeen] = useState<Seen | null>(null);

  useEffect(() => {
    if (!rule) {
      setSeen(null);
      return;
    }
    let current = true;
    const show = (preview: ThumbnailPreview | null, problem: string | null) => {
      if (current) {
        setSeen({ rule, preview, problem });
      }
    };
    previewThumbnailStyle(store.getState(), rule).then(
      (preview) => show(preview, null),
      (error) => show(null, errorMessage(error))
    );
    return () => {
      current = false;
    };
  }, [store, rule]);

  return seen?.rule === rule ? seen : null;
};

const Value = ({ children }: { children: string }) => (
  <span className="inline-flex items-center gap-1.5">
    {children.startsWith("#") ? (
      <span
        aria-hidden="true"
        className="size-3 shrink-0 rounded-full border border-border"
        style={{ backgroundColor: children }}
      />
    ) : null}
    {children}
  </span>
);

const ChangeRow = ({ change }: { change: ThumbnailChange }) => (
  <div className="flex items-start justify-between gap-3">
    <dt className="text-muted-foreground">{change.label}</dt>
    <dd className="flex flex-wrap items-center justify-end gap-x-1.5 text-right tabular-nums">
      <span className="text-muted-foreground">
        <Value>{change.before}</Value>
      </span>
      <ArrowRight
        aria-hidden="true"
        className="size-3 shrink-0 text-muted-foreground"
      />
      <span className="sr-only">becomes</span>
      <Value>{change.after}</Value>
    </dd>
  </div>
);

const PreviewList = ({ seen }: { seen: Seen | null }) => {
  if (!seen) {
    return (
      <output className="flex items-center gap-2 text-muted-foreground">
        <Spinner className="size-4" />
        Looking at your picture
      </output>
    );
  }
  if (!seen.preview) {
    return (
      <p className="text-destructive" role="alert">
        {seen.problem}
      </p>
    );
  }
  const { lines, notes } = seen.preview;
  return (
    <>
      {lines.length > 0 ? (
        <dl className="flex flex-col gap-1.5">
          {lines.map((change) => (
            <ChangeRow
              change={change}
              key={`${change.label} ${change.before} ${change.after}`}
            />
          ))}
        </dl>
      ) : (
        <p>Nothing to change: the picture fits this style.</p>
      )}
      {notes.length > 0 ? (
        <ul className="flex flex-col gap-1 text-muted-foreground">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
    </>
  );
};

interface ThumbnailStyleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Inside the `EditorStoreProvider` of the image it changes. */
export const ThumbnailStyleDialog = ({
  open,
  onOpenChange,
}: ThumbnailStyleDialogProps) => {
  const store = useEditorStoreApi();
  const { styles, chosen, choose } = useThumbnailStyles(open);
  const seen = usePreview(store, open && chosen ? chosen.rule : null);
  const preview = seen?.preview ?? null;

  const apply = () =>
    runPresetTask(() => {
      if (!(preview && chosen)) {
        return;
      }
      applyThumbnailPreview(store.getState(), preview);
      playSuccess();
      toast.success(`The thumbnail has the look of "${chosen.name}"`, {
        description: "Undo takes it all back in one step.",
      });
      onOpenChange(false);
    }, "The style could not be applied");

  return (
    <Credenza onOpenChange={onOpenChange} open={open}>
      <CredenzaContent className="sm:max-w-lg">
        <CredenzaHeader>
          <CredenzaTitle>Thumbnail style</CredenzaTitle>
          <CredenzaDescription>
            {styles.length > 0
              ? "Changes the light of your photos and the look, size and place of your words. What they say stays."
              : "No style has a thumbnail part yet. Measure the thumbnail of a video on the Styles page and make a style from it."}
          </CredenzaDescription>
        </CredenzaHeader>
        {styles.length > 0 ? (
          <div className="flex flex-col gap-3 text-[13px]">
            <ChoiceField
              label="Style"
              onChange={choose}
              options={[
                { value: NO_STYLE, label: "Choose a style" },
                ...styles.map(({ id, name }) => ({ value: id, label: name })),
              ]}
              value={chosen?.id ?? NO_STYLE}
            />
            {chosen ? <PreviewList seen={seen} /> : null}
          </div>
        ) : null}
        <CredenzaFooter>
          <Button
            onClick={() => {
              playClick();
              onOpenChange(false);
            }}
            variant="ghost"
          >
            Cancel
          </Button>
          <Button
            disabled={!preview || preview.lines.length === 0}
            onClick={() => {
              apply().catch(() => undefined);
            }}
          >
            Apply
          </Button>
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
};
