"use client";

import { PolarEmbedCheckout } from "@polar-sh/checkout/embed";
import { useEffect, useState } from "react";
import { download as playDownload } from "@/lib/sounds";
import { AgentsSection } from "./home/agents";
import { DesignSection } from "./home/design";
import { EditSection } from "./home/edit";
import { Faq } from "./home/faq";
import { Hero } from "./home/hero";
import { LastCall } from "./home/last-call";
import { Pricing } from "./home/pricing";
import { Promises } from "./home/promises";
import { RecordSection } from "./home/record";
import { DownloadEmailDialog } from "./site/download-dialog";
import { SiteFrame } from "./site/site-frame";

/** The home page: the product in four sections, then the price. */
export default function LandingPage() {
  const [showDownload, setShowDownload] = useState(false);

  useEffect(() => {
    PolarEmbedCheckout.init();
  }, []);

  const openDownload = () => {
    playDownload();
    setShowDownload(true);
  };

  return (
    <>
      <SiteFrame cta={{ label: "Download", onClick: openDownload }}>
        <Hero onDownload={openDownload} />
        <RecordSection />
        <EditSection />
        <DesignSection />
        <AgentsSection />
        <Promises />
        <Pricing onDownload={openDownload} />
        <Faq />
        <LastCall onDownload={openDownload} />
      </SiteFrame>
      <DownloadEmailDialog onOpenChange={setShowDownload} open={showDownload} />
    </>
  );
}
