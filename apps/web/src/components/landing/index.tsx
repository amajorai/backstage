"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { detectPlatform } from "@/app/download/platforms";
import { afterPress } from "@/lib/after-press";
import { download as playDownload } from "@/lib/sounds";
import { useOnDemand } from "@/lib/use-on-demand";
import { AgentsSection } from "./home/agents";
import { Asks } from "./home/asks";
import { DesignSection } from "./home/design";
import { EditSection } from "./home/edit";
import { Faq } from "./home/faq";
import { Hero } from "./home/hero";
import { LastCall } from "./home/last-call";
import { Pricing } from "./home/pricing";
import { Promises } from "./home/promises";
import { RecordSection } from "./home/record";
import { Toolkit } from "./home/toolkit";
import { DRAWN_LATER, useDrawnLater } from "./home/use-drawn-later";
import { Watching } from "./site/cast";
import { SiteFrame } from "./site/site-frame";

const loadEmailDialog = () =>
  import("./site/download-dialog").then((m) => m.DownloadEmailDialog);

const neverChanges = () => () => undefined;

/** The home page: the product in four chapters, then the price. */
export default function LandingPage() {
  const [showDownload, setShowDownload] = useState(false);
  useDrawnLater();

  // Only a visitor who cannot install the app ever opens the email form, so
  // only they fetch it, once the page has loaded.
  const needsEmail = useSyncExternalStore(
    neverChanges,
    () => !detectPlatform(),
    () => false
  );
  const [EmailDialog, loadDialog] = useOnDemand(loadEmailDialog, needsEmail);

  const router = useRouter();

  // On a computer every Download button goes to the download page, as the
  // nav does on every other page of the site. A phone cannot install the
  // app, so there the visitor gets the link by email instead.
  const openDownload = () => {
    playDownload();
    if (detectPlatform()) {
      router.push("/download");
      return;
    }
    if (EmailDialog) {
      // The form is a lot of work for a slow phone, so the button shows its
      // press first. Drawn at once then, while Safari still counts it as part
      // of the press and opens the keyboard for the first field.
      afterPress(() => flushSync(() => setShowDownload(true)));
      return;
    }
    loadDialog().then(
      () => setShowDownload(true),
      () => router.push("/download")
    );
  };

  return (
    <>
      <SiteFrame cta={{ label: "Download", onClick: openDownload }}>
        <Watching className={DRAWN_LATER}>
          <Hero onDownload={openDownload} />
          <Toolkit />
          <RecordSection />
          <EditSection />
          <DesignSection />
          <AgentsSection />
          <Asks />
          <Promises />
          <Pricing onDownload={openDownload} />
          <Faq />
          <LastCall onDownload={openDownload} />
        </Watching>
      </SiteFrame>
      {EmailDialog ? (
        <EmailDialog onOpenChange={setShowDownload} open={showDownload} />
      ) : null}
    </>
  );
}
