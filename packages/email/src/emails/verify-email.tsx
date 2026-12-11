/** @jsxImportSource react */
import {
  ActionButton,
  LinkFallback,
  Muted,
  Paragraph,
} from "../components/blocks";
import { EmailLayout } from "../components/layout";
import { greeting } from "../greeting";

export const VERIFY_SUBJECT = "Verify your email for Backstage";

export interface VerifyEmailProps {
  /** How long the link works, in seconds (better-auth's expiresIn). */
  expiresInSeconds: number;
  /** The account's name, if it is a plain one. */
  name?: string | null;
  /** The verification link better-auth made for this account. */
  url: string;
}

/** "one hour", "2 hours", "30 minutes". */
export function describeDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? "one hour" : `${hours} hours`;
  }
  return minutes === 1 ? "one minute" : `${minutes} minutes`;
}

export function VerifyEmail({ expiresInSeconds, name, url }: VerifyEmailProps) {
  const lasts = describeDuration(expiresInSeconds);
  return (
    <EmailLayout
      heading="Just checking it's you."
      preview={`One click shows this inbox is yours. The link works for ${lasts}.`}
      reason="You got this because this address was used to sign up or sign in at backstage.amajor.ai."
    >
      <Paragraph>{greeting(name)}</Paragraph>
      <Paragraph>
        Someone made a Backstage account with this address, hopefully you.
        Verify it and your licenses and billing show up in your account.
      </Paragraph>
      <ActionButton href={url}>Verify my email</ActionButton>
      <Paragraph>
        Open it in the browser where you're signed in to Backstage. Anywhere
        else, it asks you to sign in first.
      </Paragraph>
      <LinkFallback
        href={url}
        label="Button not playing along? Paste this into that browser:"
      />
      <Muted>The link works for {lasts}, then it takes a bow.</Muted>
      <Muted>Didn't make an account? Ignore this and nothing happens.</Muted>
    </EmailLayout>
  );
}
