import { renderDownloadLinkEmail } from "@backstage/email";
import { sendMail } from "./mail-delivery";

/** The download page hands each visitor the build for their own computer. */
const DOWNLOAD_PAGE_URL = "https://backstage.amajor.ai/download";
const RELEASES_URL = "https://github.com/amajorai/backstage/releases/latest";

/** Sends the mail a visitor asked for on the site. Throws when it does not go. */
export async function sendDownloadLink(
  email: string,
  name: string
): Promise<void> {
  await sendMail(
    email,
    await renderDownloadLinkEmail({
      downloadUrl: DOWNLOAD_PAGE_URL,
      name,
      releasesUrl: RELEASES_URL,
    })
  );
}
