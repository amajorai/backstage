import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { notFound } from "next/navigation";
import { ImageResponse } from "next/og";

import { getPageImageUrl, source } from "@/lib/source";

export const revalidate = false;

/*
 * The share card for a docs page, in the website's colours: the bright paper
 * page, warm ink, the app-icon tile of the camera b with its red record light,
 * and a strip of the cast's colours along the foot.
 */
const PAGE = "#fdfcfa";
const PANEL = "#f4f2ee";
const INK = "#151414";
const INK_SOFT = "rgba(21, 20, 20, 0.66)";
const ACCENT = "#d9402a";
const CAST = ["#ff5a47", "#ff9a3d", "#ffc83d", "#2fc27f", "#4f9dff", "#8d74ff"];

// The app icon, the same drawing as the site's BackstageMark tile.
const MARK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><mask id="b" maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512"><rect fill="#fff" x="110" y="70" width="98" height="378" rx="42"/><circle fill="#fff" cx="288" cy="318" r="130"/><rect fill="#000" x="136" y="118" width="46" height="46" rx="18"/><circle fill="#000" cx="292" cy="318" r="72"/><circle fill="#fff" cx="292" cy="318" r="40"/><circle fill="#000" cx="307" cy="303" r="12"/></mask></defs><rect fill="#1c1a1a" width="512" height="512" rx="116"/><rect fill="#ff5a47" x="126" y="42" width="66" height="56" rx="18"/><rect fill="#fbf6ec" width="512" height="512" mask="url(#b)"/></svg>`;
const MARK_SRC = `data:image/svg+xml;base64,${Buffer.from(MARK_SVG).toString("base64")}`;

const fontDir = join(process.cwd(), "src", "app", "og", "fonts");
const fonts = Promise.all([
  readFile(join(fontDir, "bricolage-grotesque-700.ttf")),
  readFile(join(fontDir, "instrument-sans-500.ttf")),
]);

function clip(text: string | undefined, max: number): string {
  if (!text) {
    return "";
  }
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** The sidebar folder a page sits in, such as "Record", for the kicker. */
function sectionOf(url: string): string {
  for (const node of source.getPageTree().children) {
    if (node.type !== "folder" || typeof node.name !== "string") {
      continue;
    }
    const pages = [node.index, ...node.children];
    if (pages.some((child) => child?.type === "page" && child.url === url)) {
      return node.name;
    }
  }
  return "Documentation";
}

export async function GET(
  _req: Request,
  { params }: RouteContext<"/og/docs/[...slug]">
) {
  const { slug } = await params;
  // The last segment is "image.png".
  const page = source.getPage(slug.slice(0, -1));
  if (!page) {
    notFound();
  }

  const [display, body] = await fonts;
  const title = clip(page.data.title, 60);
  const description = clip(page.data.description, 150);

  return new ImageResponse(
    <div
      style={{
        background: PAGE,
        color: INK,
        display: "flex",
        flexDirection: "column",
        fontFamily: "Instrument Sans",
        height: "100%",
        width: "100%",
      }}
    >
      <div
        style={{
          display: "flex",
          flex: 1,
          flexDirection: "column",
          padding: "64px 72px 0",
        }}
      >
        <div style={{ alignItems: "center", display: "flex", gap: 20 }}>
          {/* biome-ignore lint/performance/noImgElement: next/og draws plain img tags */}
          <img alt="" height={64} src={MARK_SRC} width={64} />
          <span
            style={{
              fontFamily: "Bricolage Grotesque",
              fontSize: 36,
              letterSpacing: -0.5,
            }}
          >
            Backstage
          </span>
          <span
            style={{
              background: PANEL,
              borderRadius: 999,
              color: INK_SOFT,
              fontSize: 24,
              padding: "6px 18px",
            }}
          >
            Docs
          </span>
        </div>
        <div
          style={{
            color: ACCENT,
            display: "flex",
            fontSize: 28,
            marginTop: 72,
          }}
        >
          {sectionOf(page.url)}
        </div>
        <div
          style={{
            display: "flex",
            fontFamily: "Bricolage Grotesque",
            fontSize: title.length > 32 ? 72 : 88,
            letterSpacing: -2,
            lineHeight: 1.02,
            marginTop: 12,
          }}
        >
          {title}
        </div>
        {description ? (
          <div
            style={{
              color: INK_SOFT,
              display: "flex",
              fontSize: 30,
              lineHeight: 1.35,
              marginTop: 24,
              maxWidth: 980,
            }}
          >
            {description}
          </div>
        ) : null}
      </div>
      <div style={{ display: "flex", height: 14, width: "100%" }}>
        {CAST.map((colour) => (
          <div key={colour} style={{ background: colour, flex: 1 }} />
        ))}
      </div>
    </div>,
    {
      fonts: [
        {
          data: display,
          name: "Bricolage Grotesque",
          style: "normal",
          weight: 700,
        },
        { data: body, name: "Instrument Sans", style: "normal", weight: 500 },
      ],
      height: 630,
      width: 1200,
    }
  );
}

export function generateStaticParams() {
  return source.getPages().map((page) => ({
    lang: page.locale,
    slug: getPageImageUrl(page).segments,
  }));
}
