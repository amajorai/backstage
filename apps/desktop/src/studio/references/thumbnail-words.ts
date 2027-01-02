// A thumbnail in plain words: the finding of one video, and the same words
// for the thumbnail part of a style. Pure.

import { countLabel } from "@/lib/count-label";
import { formatPercent } from "@/studio/lib/format";
import type { ThumbnailRule } from "@/studio/presets/edit-style/types";
import {
  colourLine,
  type FindingRow,
  letterWords,
  surenessOf,
} from "@/studio/references/findings";
import type {
  ReferenceThumbnail,
  ThumbnailFinding,
  ThumbnailSubject,
  ThumbnailText,
} from "@/studio/references/types";

/** The middle third of the picture. */
const THIRD = 1 / 3;

/** "at the top left", "on the right" or "in the middle". */
export const placeWords = ({ x, y }: { x: number; y: number }): string => {
  let across = "";
  if (x < THIRD) {
    across = "left";
  } else if (x > 1 - THIRD) {
    across = "right";
  }
  if (y < THIRD) {
    return ["at the top", across].filter(Boolean).join(" ");
  }
  if (y > 1 - THIRD) {
    return ["at the bottom", across].filter(Boolean).join(" ");
  }
  return across ? `on the ${across}` : "in the middle";
};

type TextLook = Omit<ThumbnailText, "share">;

const drawnWith = (text: TextLook): string =>
  [
    text.strokeColor ? "an outline" : null,
    text.plateColor ? "a coloured box behind them" : null,
  ]
    .filter((part) => part !== null)
    .join(" and ");

const textWords = (text: TextLook): string => {
  const extra = drawnWith(text);
  return [
    `${countLabel(Math.round(text.words), "word")} ${placeWords(text)}, ${letterWords(text)}, size ${formatPercent(text.size)}`,
    extra ? `, with ${extra}` : "",
  ].join("");
};

const subjectWords = (subject: ThumbnailSubject): string =>
  `A person or thing in front ${placeWords({ x: subject.x, y: 0.5 })}, ${formatPercent(subject.width)} wide and ${formatPercent(subject.height)} high`;

const subjectLine = (subject: ThumbnailFinding["subject"]): string => {
  if (subject === undefined) {
    return "Not looked yet for a person or thing in front";
  }
  return subject
    ? subjectWords(subject)
    : "No person or thing stands out in front";
};

/** The colours of the picture and of its words, each one once. */
export const thumbnailColours = ({
  colour,
  text,
}: Pick<ThumbnailRule, "colour" | "text">): string[] => [
  ...new Set(
    [
      ...colour.palette,
      text?.textColor ?? null,
      text?.strokeColor ?? null,
      text?.plateColor ?? null,
    ].filter((entry) => entry !== null)
  ),
];

/** The row of the findings. It has no stills: the picture is not kept. */
export const describeThumbnail = ({
  from,
  found,
}: ReferenceThumbnail): FindingRow => {
  const { colour, text, subject } = found.value;
  return {
    key: "thumbnail",
    title: "Thumbnail",
    lines: [
      from === "link" ? "From YouTube's picture" : "From a picture you chose",
      colourLine(colour),
      ...(text
        ? [
            textWords(text),
            `The words take ${formatPercent(text.share)} of the picture`,
          ]
        : ["No words"]),
      subjectLine(subject),
    ],
    colours: thumbnailColours({ colour, text }),
    sureness: surenessOf(found.confidence),
    moments: [],
  };
};

/** One line for the thumbnail part of a style. */
export const describeThumbnailRule = ({
  colour,
  text,
  subject,
}: ThumbnailRule): string =>
  [
    colourLine(colour),
    text ? textWords(text) : "No words",
    ...(subject ? [subjectWords(subject)] : []),
  ].join(". ");
