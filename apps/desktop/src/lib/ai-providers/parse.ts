// Pure helpers that turn model answers into app data. No network, no
// settings, so they are tested directly.

import type { CarouselSlideKonva } from "./carousel";

const JSON_BLOCK_REGEX = /```json\n([\s\S]*?)\n```/;
const CODE_BLOCK_REGEX = /```\n([\s\S]*?)\n```/;

/** The JSON inside a fenced block, or the whole answer when it is not fenced. */
export const extractJson = (text: string): string => {
  const match = text.match(JSON_BLOCK_REGEX) ?? text.match(CODE_BLOCK_REGEX);
  return (match?.[1] ?? text).trim();
};

/** Parses the slides out of a model answer. Throws a readable error when there are none. */
export const parseSlides = (text: string): CarouselSlideKonva[] => {
  if (!text.trim()) {
    throw new Error("The AI returned no slides. Try again.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJson(text));
  } catch {
    throw new Error("The AI answer was not valid slide data. Try again.");
  }
  if (!Array.isArray(parsed)) {
    throw new Error("The AI answer was not a list of slides. Try again.");
  }
  return parsed.filter(
    (slide): slide is CarouselSlideKonva =>
      typeof slide === "object" &&
      slide !== null &&
      Array.isArray((slide as { layers?: unknown }).layers)
  );
};

const QUOTE_TRIM_REGEX = /^["'“”]+|["'“”]+$/g;
const MAX_TITLE_LENGTH = 60;

export const RENAME_PROMPT =
  "Generate a concise, descriptive title for this YouTube thumbnail image. Return ONLY the title text, nothing else. Max 60 characters.";

/** Cleans a model's answer into a title: first line, no quotes, at most 60 characters. */
export const cleanTitle = (raw: string): string => {
  const firstLine =
    raw
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "";
  return firstLine
    .replace(QUOTE_TRIM_REGEX, "")
    .trim()
    .slice(0, MAX_TITLE_LENGTH)
    .trim();
};
