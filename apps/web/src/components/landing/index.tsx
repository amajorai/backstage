"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { detectPlatform } from "@/app/download/platforms";
import { download as playDownload } from "@/lib/sounds";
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
import { Watching } from "./site/cast";
import { DownloadEmailDialog } from "./site/download-dialog";
import { SiteFrame } from "./site/site-frame";

/** The home page: the product in four chapters, then the price. */
export default function LandingPage() {
  const [showDownload, setShowDownload] = useState(false);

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
    setShowDownload(true);
  };

  return (
    <>
      <SiteFrame cta={{ label: "Download", onClick: openDownload }}>
        <Watching>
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
      <DownloadEmailDialog onOpenChange={setShowDownload} open={showDownload} />
    </>
  );
}
