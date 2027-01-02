// "Add links": paste links, see what they are, and add the ones you want.
// Nothing goes to Gemini from here; YouTube is asked for titles only.

import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { Textarea } from "@repo/ui/textarea";
import { useMemo, useState } from "react";
import { runPresetTask } from "@/components/presets/run-preset-task";
import { countLabel } from "@/lib/count-label";
import { click as playClick } from "@/lib/sounds";
import {
  openSettings,
  useSettingsDialogStore,
} from "@/stores/use-settings-dialog-store";
import { reportAdded } from "@/studio/references/components/add-videos";
import { FoundListCard } from "@/studio/references/components/found-list-card";
import {
  FoundVideoRow,
  OtherLinkRow,
} from "@/studio/references/components/found-video-row";
import {
  askWatchConsent,
  closeAddLinks,
  useLinksUiStore,
} from "@/studio/references/components/links-ui-store";
import {
  type FoundLinks,
  useFoundLinks,
} from "@/studio/references/components/use-found-links";
import {
  linkKey,
  MAX_PASTED_LINKS,
  type PastedLink,
  youtubeUrl,
} from "@/studio/references/links/parse-links";
import { isListLink, keysOf } from "@/studio/references/links/pick-links";
import { useWatchConsentStore } from "@/studio/references/links/watch-consent";
import { addReferenceLinks } from "@/studio/references/reference-actions";
import { useReferenceCollectionsStore } from "@/studio/references/references-store";
import { measureNewLinkPictures } from "@/studio/references/thumbnail-actions";

const videoKey = (videoId: string): string =>
  linkKey({ type: "link", url: youtubeUrl(videoId), videoId });

interface FoundLinkProps {
  link: PastedLink;
  found: FoundLinks;
  present: ReadonlySet<string>;
}

const FoundLink = ({ link, found, present }: FoundLinkProps) => {
  if (isListLink(link)) {
    return (
      <li className="py-1">
        <FoundListCard
          choice={found.choiceOf(link)}
          isPresent={(videoId) => present.has(videoKey(videoId))}
          link={link}
          onChoose={(choice) => found.choose(link, choice)}
          onRetry={() => found.retry(link)}
          result={found.resultOf(link)}
        />
      </li>
    );
  }
  const row = {
    present: present.has(link.key),
    ticked: !found.unticked.has(link.key),
    onTick: (ticked: boolean) => found.tick(link.key, ticked),
  };
  return link.kind === "video" ? (
    <FoundVideoRow
      {...row}
      video={found.videoOf(link.videoId)}
      videoId={link.videoId}
    />
  ) : (
    <OtherLinkRow {...row} title={link.title} />
  );
};

/** Why lengths are missing, with the way to the key. */
const KeyNote = ({ found }: { found: FoundLinks }) => {
  const videos = found.links.some(({ kind }) => kind === "video");
  if (!videos || (found.hasKey && !found.notice)) {
    return null;
  }
  return (
    <p className="text-muted-foreground text-xs">
      {found.notice?.message ?? "Lengths show with your own YouTube key."}{" "}
      {found.notice && !found.notice.needsKey ? null : (
        <button
          className="rounded-sm text-foreground underline underline-offset-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
          onClick={() => {
            playClick();
            openSettings("youtube");
          }}
          type="button"
        >
          Set up the YouTube key
        </button>
      )}
    </p>
  );
};

const addLabel = (count: number, looking: boolean): string => {
  if (looking) {
    return "Looking up";
  }
  return count === 0 ? "Add" : `Add ${countLabel(count, "video")}`;
};

const AddLinksForm = ({ collectionId }: { collectionId: string | null }) => {
  const text = useLinksUiStore((state) => state.text);
  const collection = useReferenceCollectionsStore((state) =>
    state.presets.find(({ id }) => id === collectionId)
  );
  const references = collection?.value.references;
  const present = useMemo(() => keysOf(references ?? []), [references]);
  const found = useFoundLinks(text, present);
  const [adding, setAdding] = useState(false);
  const { chosen, busy, links } = found;
  const nothingFound = text.trim() !== "" && !busy && links.length === 0;

  const add = async () => {
    setAdding(true);
    const added = await runPresetTask(async () => {
      const result = await addReferenceLinks({ collectionId, links: chosen });
      reportAdded(result.added.length, result.skipped);
      closeAddLinks();
      const forGemini = result.added.some(
        ({ source, status }) =>
          source.type === "link" && source.videoId && status === "waiting"
      );
      measureNewLinkPictures(result.collectionId, result.added).catch(
        () => undefined
      );
      if (forGemini && useWatchConsentStore.getState().choice === null) {
        askWatchConsent();
      }
    }, "The links could not be added");
    if (!added) {
      setAdding(false);
    }
  };

  return (
    <>
      <CredenzaHeader>
        <CredenzaTitle>Add links</CredenzaTitle>
        <CredenzaDescription>
          Videos, Shorts, playlists and channels, to{" "}
          {collection ? `"${collection.name}"` : "a new collection"}. YouTube is
          asked for their titles and pictures.
        </CredenzaDescription>
      </CredenzaHeader>
      <div className="flex min-w-0 flex-col gap-3 md:max-h-[60vh] md:overflow-y-auto md:p-1">
        <Textarea
          aria-invalid={nothingFound}
          aria-label="Links, one or many"
          autoFocus
          className="max-h-40 break-all"
          disabled={adding}
          onChange={({ target }) =>
            useLinksUiStore.setState({ text: target.value })
          }
          placeholder="https://www.youtube.com/watch?v="
          spellCheck={false}
          value={text}
        />
        {nothingFound ? (
          <p className="text-destructive text-xs" role="alert">
            There is no link in this text.
          </p>
        ) : null}
        {links.length === MAX_PASTED_LINKS ? (
          <p className="text-muted-foreground text-xs">
            Only the first {MAX_PASTED_LINKS} links are used. Add the rest after
            these.
          </p>
        ) : null}
        <KeyNote found={found} />
        {links.length > 0 ? (
          <ul className="flex flex-col">
            {links.map((link) => (
              <FoundLink
                found={found}
                key={link.key}
                link={link}
                present={present}
              />
            ))}
          </ul>
        ) : null}
      </div>
      <CredenzaFooter>
        <Button
          disabled={adding}
          onClick={() => {
            playClick();
            closeAddLinks();
          }}
          variant="ghost"
        >
          Cancel
        </Button>
        <Button
          disabled={adding || busy || chosen.length === 0}
          onClick={() => {
            add().catch(() => undefined);
          }}
        >
          {addLabel(chosen.length, busy && text.trim() !== "")}
        </Button>
      </CredenzaFooter>
    </>
  );
};

export const AddLinksDialog = () => {
  const addTo = useLinksUiStore((state) => state.addTo);
  // Settings opens over the window for a key; the links are back after it.
  const settingsOpen = useSettingsDialogStore((state) => state.open);
  return (
    <Credenza
      onOpenChange={(open) => {
        if (!(open || useSettingsDialogStore.getState().open)) {
          closeAddLinks();
        }
      }}
      open={addTo !== null && !settingsOpen}
    >
      <CredenzaContent className="sm:max-w-xl">
        {addTo ? <AddLinksForm collectionId={addTo.collectionId} /> : null}
      </CredenzaContent>
    </Credenza>
  );
};
