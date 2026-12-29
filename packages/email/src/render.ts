import { render } from "@react-email/render";
import { createElement, type ReactElement } from "react";
import {
  DOWNLOAD_SUBJECT,
  DownloadLinkEmail,
  type DownloadLinkEmailProps,
} from "./emails/download-link-email";
import {
  RESET_SUBJECT,
  ResetPasswordEmail,
  type ResetPasswordEmailProps,
} from "./emails/reset-password-email";
import {
  VERIFY_SUBJECT,
  VerifyEmail,
  type VerifyEmailProps,
} from "./emails/verify-email";

/** What a mail service needs: both parts go out in the same message. */
export interface RenderedEmail {
  html: string;
  subject: string;
  text: string;
}

/** The headline reads as a sentence in plain text, not in capitals. */
const htmlToTextOptions = {
  selectors: [{ selector: "h1", options: { uppercase: false } }],
};

async function renderEmail(
  subject: string,
  element: ReactElement
): Promise<RenderedEmail> {
  const [html, text] = await Promise.all([
    render(element),
    render(element, { plainText: true, htmlToTextOptions }),
  ]);
  return { subject, html, text };
}

export function renderDownloadLinkEmail(
  props: DownloadLinkEmailProps
): Promise<RenderedEmail> {
  return renderEmail(DOWNLOAD_SUBJECT, createElement(DownloadLinkEmail, props));
}

export function renderResetPasswordEmail(
  props: ResetPasswordEmailProps
): Promise<RenderedEmail> {
  return renderEmail(RESET_SUBJECT, createElement(ResetPasswordEmail, props));
}

export function renderVerifyEmail(
  props: VerifyEmailProps
): Promise<RenderedEmail> {
  return renderEmail(VERIFY_SUBJECT, createElement(VerifyEmail, props));
}
