"use client";

import { useState } from "react";
import "./design.css";
import { DOCS_URL } from "../content";
import { Feature } from "./feature";

// Eight looks from the template gallery. Each one is just colours: the
// layout, the cut-out and the type are the same thumbnail.
const LOOKS = [
  { bg: "#ff5a36", ink: "#fff6ea", disc: "#1d0f0b", shirt: "#f6eddc" },
  {
    bg: "#0f3d44",
    ink: "#f6eddc",
    disc: "#f1c04e",
    shirt: "#c0141f",
    flip: true,
  },
  { bg: "#f1c04e", ink: "#1d1206", disc: "#1d1206", shirt: "#ff5a36" },
  {
    bg: "#1e1450",
    ink: "#fff6ea",
    disc: "#ff7ab8",
    shirt: "#1e1450",
    flip: true,
  },
  {
    bg: "#c0141f",
    ink: "#fff6ea",
    disc: "#fdf0d8",
    shirt: "#13254a",
    flip: true,
  },
  { bg: "#e8e2d6", ink: "#13254a", disc: "#27497a", shirt: "#f1c04e" },
  {
    bg: "#13254a",
    ink: "#fff6ea",
    disc: "#f6a019",
    shirt: "#e8e2d6",
    flip: true,
  },
  { bg: "#2f6b4f", ink: "#fff6ea", disc: "#d7f2df", shirt: "#c0141f" },
];

function Person({ shirt }: { shirt: string }) {
  return (
    <svg aria-hidden="true" className="bh-th-person" viewBox="0 0 100 100">
      <path d="M14 100 C16 76 30 66 50 66 C70 66 84 76 86 100 Z" fill={shirt} />
      <path d="M42 56 h16 v14 c-4 4 -12 4 -16 0 Z" fill="#c99877" />
      <ellipse cx="50" cy="40" fill="#e3b593" rx="17" ry="20" />
      <path
        d="M32 38 C30 20 42 14 52 15 C64 15 71 23 68 38 C66 30 60 26 50 27 C40 27 35 31 32 38 Z"
        fill="#2b1a12"
      />
    </svg>
  );
}

function Thumb({
  look,
  title,
}: {
  look: (typeof LOOKS)[number];
  title: string;
}) {
  return (
    <div
      className="bh-th"
      data-flip={look.flip ? "" : undefined}
      style={{ background: look.bg, color: look.ink }}
    >
      <span className="bh-sign bh-th-title">{title || "Your title"}</span>
      <span className="bh-th-rule" />
      <span className="bh-th-disc" style={{ background: look.disc }}>
        <Person shirt={look.shirt} />
      </span>
    </div>
  );
}

/** One title, typed once, set on every template at the same time. */
function ThumbWall() {
  const [title, setTitle] = useState("I edited this in 10 minutes");
  return (
    <div className="bh-wall">
      <label className="bh-wall-input">
        <span>Title</span>
        <input
          maxLength={34}
          onChange={(e) => setTitle(e.target.value)}
          spellCheck={false}
          value={title}
        />
      </label>
      <div className="bh-wall-grid">
        {LOOKS.map((look) => (
          <Thumb key={look.bg} look={look} title={title} />
        ))}
      </div>
    </div>
  );
}

export function DesignSection() {
  return (
    <Feature
      cast="frame"
      demo={<ThumbWall />}
      eyebrow="Design"
      guide={{
        href: `${DOCS_URL}/docs/design/editor`,
        label: "Read the design guide",
      }}
      hint="Type your own title. Every template follows."
      id="design"
      lead="Pull a frame from your video, cut yourself out of the background on your own device, and set the title. Start from a template or a blank canvas."
      number="03"
      points={[
        "Layers you can group, lock and align",
        "Background removal that runs on your device",
        "Export PNG, JPEG, WebP, PDF and SVG, up to 3x",
      ]}
      tint="var(--c-blue)"
      title="Then make the thumbnail."
      wide
    />
  );
}
