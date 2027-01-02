// Asks before the first YouTube link goes to Gemini: what is sent, where it
// goes, and what it is used for. Only this window gives the agreement.

import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { click as playClick, success as playSuccess } from "@/lib/sounds";
import { useLinksUiStore } from "@/studio/references/components/links-ui-store";
import {
  useWatchConsentStore,
  type WatchChoice,
} from "@/studio/references/links/watch-consent";

const FACTS = [
  {
    title: "What is sent",
    text: "The link of each public YouTube video in your collections, with questions about its cuts, captions, titles, layout and colours.",
  },
  {
    title: "Where it goes",
    text: "To Google's Gemini API, with your own Gemini key. Google takes the video from YouTube. It can cost what your plan with Google says, and on the free plan Google may use what is sent to improve its products.",
  },
  {
    title: "What is never sent",
    text: "Your own videos, files and projects, and the thumbnails: those are measured on this computer.",
  },
  {
    title: "What comes back",
    text: "The findings are kept on this computer, for your styles.",
  },
];

const close = (): void => useLinksUiStore.setState({ askingConsent: false });

const answer = (choice: WatchChoice): void => {
  useWatchConsentStore.getState().choose(choice);
  close();
};

export const WatchConsentDialog = () => {
  const open = useLinksUiStore((state) => state.askingConsent);
  return (
    <Credenza
      onOpenChange={(next) => {
        if (!next) {
          close();
        }
      }}
      open={open}
    >
      <CredenzaContent className="sm:max-w-lg">
        <CredenzaHeader>
          <CredenzaTitle>Let Gemini watch your YouTube links?</CredenzaTitle>
          <CredenzaDescription>
            Backstage downloads no videos. Gemini can watch public YouTube
            videos and tell how they are edited.
          </CredenzaDescription>
        </CredenzaHeader>
        <dl className="flex flex-col gap-3 text-[13px]">
          {FACTS.map(({ title, text }) => (
            <div className="flex flex-col gap-0.5" key={title}>
              <dt className="font-medium">{title}</dt>
              <dd className="text-muted-foreground">{text}</dd>
            </div>
          ))}
        </dl>
        <p className="text-[13px] text-muted-foreground">
          This is remembered, also for links you or an agent add later. You can
          stop it on the Styles page at any time.
        </p>
        <CredenzaFooter>
          <Button
            onClick={() => {
              playClick();
              answer("declined");
            }}
            variant="ghost"
          >
            Not now
          </Button>
          <Button
            onClick={() => {
              playSuccess();
              answer("agreed");
            }}
          >
            Let Gemini watch
          </Button>
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
};
