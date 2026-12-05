import { Watching } from "@/components/landing/site/cast";
import { HouseHead } from "@/components/landing/site/house-notes";
import { SiteFrame } from "@/components/landing/site/site-frame";
import { pageMetadata } from "@/lib/page-metadata";
import { BrandKit, BrandStage, KitButton } from "./brand-kit";
import "./brand.css";
import "./brand-panels.css";

export const metadata = pageMetadata({
  title: "Brand kit",
  description:
    "Download the Backstage logo, the cast, the colours and the typefaces, with a few short rules for using them.",
  path: "/brand",
});

export default function BrandPage() {
  return (
    <SiteFrame cta={{ href: "/download", label: "Download" }}>
      <Watching>
        <HouseHead
          aside={<BrandStage />}
          eyebrow="Brand kit"
          lead={
            <>
              <p>
                Writing about Backstage, or linking to it? Here are the logo,
                the cast, the colours and the type. Take the whole kit, or one
                file at a time.
              </p>
              <KitButton />
            </>
          }
          title={
            <>
              Our logo, <em>ready to use.</em>
            </>
          }
        />
        <BrandKit />
      </Watching>
    </SiteFrame>
  );
}
