import { Card, Cards } from "fumadocs-ui/components/card";
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
} from "fumadocs-ui/layouts/docs/page";

import { docsRoute, mainSiteUrl } from "@/lib/shared";

/**
 * What a reader sees at an address the docs do not have. It sits inside the
 * docs layout, so the header, the search and the page list are all there,
 * and it offers the pages people usually came for.
 */
export function DocsNotFound() {
  return (
    <DocsPage>
      <DocsTitle>There is no page at this address</DocsTitle>
      <DocsDescription>
        The link may be old or have a typo. Search the docs, pick a page from
        the list, or start from one of these.
      </DocsDescription>
      <DocsBody>
        <Cards>
          <Card
            description="Every guide, from your first recording to AI agents."
            href={docsRoute}
            title="Docs home"
          />
          <Card
            description="Download and install the app on Windows, macOS or Linux."
            href={`${docsRoute}/get-started/install`}
            title="Install Backstage"
          />
          <Card
            description="Record, edit and export a video in a few minutes."
            href={`${docsRoute}/get-started/quickstart`}
            title="Make your first video"
          />
          <Card
            description="Fixes for the most common problems."
            href={`${docsRoute}/reference/troubleshooting`}
            title="Fix a problem"
          />
          <Card
            description="The app, the download and the price."
            external={false}
            href={mainSiteUrl}
            title="Backstage website"
          />
        </Cards>
      </DocsBody>
    </DocsPage>
  );
}
