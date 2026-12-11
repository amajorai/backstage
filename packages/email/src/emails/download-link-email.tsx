/** @jsxImportSource react */
import {
  ActionButton,
  LinkFallback,
  Muted,
  Paragraph,
} from "../components/blocks";
import { EmailLayout } from "../components/layout";
import { greeting } from "../greeting";

export const DOWNLOAD_SUBJECT = "Here's your Backstage download";

export interface DownloadLinkEmailProps {
  /** The download page, which offers the build for the visitor's system. */
  downloadUrl: string;
  /** The name typed into the form. Only a plain name is echoed back. */
  name?: string | null;
  /** Every build of the latest release, for picking a file by hand. */
  releasesUrl: string;
}

export function DownloadLinkEmail({
  downloadUrl,
  name,
  releasesUrl,
}: DownloadLinkEmailProps) {
  return (
    <EmailLayout
      heading="The stage is yours."
      preview="One click and you get the right build for your computer: Mac, Windows or Linux."
      reason="You got this because someone asked for a Backstage download link at backstage.amajor.ai with this address."
    >
      <Paragraph>{greeting(name)}</Paragraph>
      <Paragraph>
        Here's the link you asked for. Press the button and we'll hand you the
        right build for your computer, on Mac, Windows or Linux.
      </Paragraph>
      <ActionButton href={downloadUrl}>Download Backstage</ActionButton>
      <Paragraph>
        Every feature works for free, and nothing you record leaves your
        machine. A license only takes the small badge off your exports.
      </Paragraph>
      <LinkFallback
        href={releasesUrl}
        label="Rather pick the file yourself? Every build is on GitHub:"
      />
      <Muted>
        Didn't ask for this? Ignore it. We haven't added you to any list, so
        this is the only email you'll get.
      </Muted>
    </EmailLayout>
  );
}
