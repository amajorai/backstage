import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { PRICE } from "@/components/landing/content";

export const alt =
  "Backstage: screen recorder, video editor and thumbnail maker in one desktop app";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpengraphImage() {
  const logo = await readFile(
    join(process.cwd(), "public/favicon/web-app-manifest-512x512.png")
  );
  const logoSrc = `data:image/png;base64,${logo.toString("base64")}`;

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "72px 80px",
        background:
          "radial-gradient(ellipse at 50% 0%, #5c0817 0%, #120c0d 62%)",
        color: "#f4ead8",
        fontFamily: "serif",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
        {/* biome-ignore lint/performance/noImgElement: ImageResponse needs a plain img */}
        <img alt="" height={84} src={logoSrc} width={84} />
        <div style={{ fontSize: 46, fontWeight: 700, letterSpacing: -1 }}>
          Backstage
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div
          style={{
            fontSize: 68,
            fontWeight: 700,
            lineHeight: 1.05,
            letterSpacing: -2,
          }}
        >
          Record, edit and design in one studio.
        </div>
        <div style={{ fontSize: 32, color: "rgba(244,234,216,0.72)" }}>
          Screen recorder, video editor, thumbnail maker and AI agents.
        </div>
      </div>
      <div
        style={{
          display: "flex",
          gap: 28,
          fontSize: 26,
          color: "#ecbc60",
          textTransform: "uppercase",
          letterSpacing: 3,
        }}
      >
        <span>Mac · Windows · Linux</span>
        <span>Open source</span>
        <span>{`$${PRICE} once`}</span>
      </div>
    </div>,
    size
  );
}
