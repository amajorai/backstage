/** @jsxImportSource react */
import { Button, Link, Section, Text } from "@react-email/components";
import type { ReactNode } from "react";
import { fonts, light } from "../theme";

/** A body paragraph in warm ink. */
export function Paragraph({ children }: { children: ReactNode }) {
  return (
    <Text
      className="bs-text"
      style={{
        color: light.text,
        fontFamily: fonts.body,
        fontSize: 16,
        lineHeight: "26px",
        margin: "0 0 16px",
      }}
    >
      {children}
    </Text>
  );
}

/** A quieter line: the expiry, the "didn't ask for this" note. */
export function Muted({ children }: { children: ReactNode }) {
  return (
    <Text
      className="bs-muted"
      style={{
        color: light.muted,
        fontFamily: fonts.body,
        fontSize: 14,
        lineHeight: "22px",
        margin: "0 0 10px",
      }}
    >
      {children}
    </Text>
  );
}

/** The one action of the email, an ink pill like the site's main button. */
export function ActionButton({
  children,
  href,
}: {
  children: ReactNode;
  href: string;
}) {
  return (
    <Section style={{ margin: "8px 0 28px" }}>
      <Button
        className="bs-button"
        href={href}
        style={{
          backgroundColor: light.button,
          borderRadius: 999,
          color: light.buttonText,
          display: "inline-block",
          fontFamily: fonts.body,
          fontSize: 16,
          fontWeight: 600,
          lineHeight: "20px",
          padding: "15px 28px",
          textAlign: "center",
          textDecoration: "none",
        }}
      >
        {children}
      </Button>
    </Section>
  );
}

/** A soft box with the full link, for when the button won't click. */
export function LinkFallback({
  href,
  label,
}: {
  href: string;
  label: ReactNode;
}) {
  return (
    <>
      <Muted>{label}</Muted>
      <Section
        className="bs-box"
        style={{
          backgroundColor: light.box,
          border: `1px solid ${light.boxBorder}`,
          borderRadius: 12,
          margin: "0 0 24px",
        }}
      >
        <Text
          style={{
            fontFamily: fonts.mono,
            fontSize: 13,
            lineHeight: "20px",
            margin: 0,
            padding: "12px 16px",
            wordBreak: "break-all",
          }}
        >
          <Link
            className="bs-link"
            href={href}
            style={{ color: light.link, textDecoration: "none" }}
          >
            {href}
          </Link>
        </Text>
      </Section>
    </>
  );
}
