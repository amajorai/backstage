/** @jsxImportSource react */
import {
  Body,
  Column,
  Container,
  Head,
  Heading,
  Html,
  Img,
  Link,
  Preview,
  Row,
  Section,
  Text,
} from "@react-email/components";
import type { ReactNode } from "react";
import {
  castColours,
  emailCss,
  FONTS_STYLESHEET,
  fonts,
  LOGO_URL,
  light,
  SITE_URL,
} from "../theme";

interface EmailLayoutProps {
  children: ReactNode;
  /** The big line at the top of the card. */
  heading: string;
  /** The inbox preview line, shown after the subject. Not in the body. */
  preview: string;
  /** Why this address got the email, for the footer. One sentence. */
  reason: string;
}

/** The logo: the app icon on its own black tile, and the name beside it. */
function Brand() {
  return (
    <Row>
      <Column
        data-skip-in-text="true"
        style={{ width: 40, verticalAlign: "middle" }}
      >
        <Link href={SITE_URL}>
          <Img
            alt="Backstage"
            height="32"
            src={LOGO_URL}
            style={{ display: "block", borderRadius: 8 }}
            width="32"
          />
        </Link>
      </Column>
      <Column style={{ verticalAlign: "middle" }}>
        <Text
          className="bs-brand"
          style={{
            margin: 0,
            color: light.heading,
            fontFamily: fonts.display,
            fontSize: 19,
            fontWeight: 700,
            letterSpacing: "-0.01em",
            lineHeight: "32px",
          }}
        >
          Backstage
        </Text>
      </Column>
    </Row>
  );
}

/** The cast's colours as one thin strip, the house lights of every email. */
function CastStrip() {
  return (
    <Row data-skip-in-text="true" style={{ marginTop: 24 }}>
      {castColours.flatMap((colour, index) => [
        index === 0 ? null : (
          <Column key={`gap-${colour}`} style={{ width: 4, fontSize: 0 }} />
        ),
        <Column
          key={colour}
          style={{
            backgroundColor: colour,
            borderRadius: 3,
            fontSize: 0,
            height: 5,
            lineHeight: "5px",
            width: "11.5%",
          }}
        >
          &nbsp;
        </Column>,
      ])}
    </Row>
  );
}

/**
 * The one shell every Backstage email uses: a paper card on a warm page with
 * the logo, the cast strip, a headline and the body, then a quiet footer that
 * says what Backstage is and why this address got the mail.
 */
export function EmailLayout({
  children,
  heading,
  preview,
  reason,
}: EmailLayoutProps) {
  return (
    <Html dir="ltr" lang="en">
      <Head>
        <meta content="light dark" name="color-scheme" />
        <meta content="light dark" name="supported-color-schemes" />
        <link href={FONTS_STYLESHEET} rel="stylesheet" />
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed stylesheet from theme.ts, no user input. */}
        <style dangerouslySetInnerHTML={{ __html: emailCss }} />
      </Head>
      <Preview>{preview}</Preview>
      <Body
        className="bs-page"
        style={{ fontFamily: fonts.body, margin: 0, padding: 0 }}
      >
        {/* The page colour sits on this wrapper, not on Body: React Email
            copies Body's style onto an inner cell the dark rules can't reach. */}
        <Section
          className="bs-page"
          style={{ backgroundColor: light.page, width: "100%" }}
        >
          <Container
            className="bs-outer"
            style={{ maxWidth: 560, padding: "40px 16px 8px" }}
          >
            <Section
              className="bs-card"
              style={{ backgroundColor: light.card, borderRadius: 20 }}
            >
              <Section
                className="bs-card-inner"
                style={{ padding: "36px 40px 34px" }}
              >
                <Brand />
                <CastStrip />
                <Heading
                  as="h1"
                  className="bs-heading"
                  style={{
                    color: light.heading,
                    fontFamily: fonts.display,
                    fontSize: 30,
                    fontWeight: 700,
                    letterSpacing: "-0.02em",
                    lineHeight: "36px",
                    margin: "30px 0 22px",
                  }}
                >
                  {heading}
                </Heading>
                {children}
              </Section>
            </Section>
            <Section
              className="bs-footer-wrap"
              style={{ padding: "18px 24px 32px" }}
            >
              <Text className="bs-footer" style={footerText}>
                <Link
                  className="bs-footer-link"
                  href={SITE_URL}
                  style={footerLink}
                >
                  Backstage
                </Link>{" "}
                records your screen, edits the video and designs the thumbnail,
                all on your own computer. Made by{" "}
                <Link
                  className="bs-footer-link"
                  href="https://amajor.ai"
                  style={footerLink}
                >
                  A Major
                </Link>
                .
              </Text>
              <Text className="bs-footer" style={footerText}>
                {reason}
              </Text>
            </Section>
          </Container>
        </Section>
      </Body>
    </Html>
  );
}

const footerText = {
  color: light.footer,
  fontFamily: fonts.body,
  fontSize: 13,
  lineHeight: "20px",
  margin: "0 0 8px",
} as const;

const footerLink = {
  color: light.text,
  fontWeight: 600,
  textDecoration: "underline",
} as const;
