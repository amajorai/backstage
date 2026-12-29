/** @jsxImportSource react */
import {
  ActionButton,
  LinkFallback,
  Muted,
  Paragraph,
} from "../components/blocks";
import { EmailLayout } from "../components/layout";
import { greeting } from "../greeting";
import { describeDuration } from "./verify-email";

export const RESET_SUBJECT = "Set a new password for Backstage";

export interface ResetPasswordEmailProps {
  /** How long the link works, in seconds. */
  expiresInSeconds: number;
  /** The account's name, if it is a plain one. */
  name?: string | null;
  /** The reset link better-auth made for this account. */
  url: string;
}

export function ResetPasswordEmail({
  expiresInSeconds,
  name,
  url,
}: ResetPasswordEmailProps) {
  const lasts = describeDuration(expiresInSeconds);
  return (
    <EmailLayout
      heading="Forgot your line? It happens."
      preview={`Set a new password. The link works once, for ${lasts}.`}
      reason="You got this because someone asked for a new password for this address at backstage.amajor.ai."
    >
      <Paragraph>{greeting(name)}</Paragraph>
      <Paragraph>
        Pick a new password for your Backstage account and you're back in. Every
        device that is signed in now gets signed out.
      </Paragraph>
      <ActionButton href={url}>Set a new password</ActionButton>
      <LinkFallback
        href={url}
        label="Button not playing along? Paste this into your browser:"
      />
      <Muted>The link works once, for {lasts}.</Muted>
      <Muted>
        Didn't ask for this? Ignore it and your password stays as it is.
      </Muted>
    </EmailLayout>
  );
}
