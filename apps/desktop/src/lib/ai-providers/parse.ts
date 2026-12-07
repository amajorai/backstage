// Pure helpers that turn model answers into app data. No network, no
// settings, so they are tested directly.

import type { CarouselSlideKonva } from "./carousel";

/** A fenced block, with or without a language tag, LF or CRLF. */
const FENCED_BLOCK_REGEX = /```[a-zA-Z]*[ \t]*\r?\n?([\s\S]*?)\r?\n?[ \t]*```/;

/**
 * The JSON in a model answer: the first fenced block (```json, ``` or any
 * other language tag, LF or CRLF), else the whole text.
 */
export const extractJson = (text: string): string => {
  const fenced = FENCED_BLOCK_REGEX.exec(text)?.[1];
  return (fenced ?? text).trim();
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

/** Opening quote to its closing quote, straight and curly. */
const QUOTE_PAIRS: Record<string, string> = {
  '"': '"',
  "'": "'",
  "“": "”",
  "‘": "’",
};

/**
 * The title without quotes the model wrapped around it. Only a matching pair
 * is taken off, so an apostrophe at either end ("'Til Dawn", "The Beatles'")
 * stays.
 */
export const unquoteTitle = (text: string): string => {
  const title = text.trim();
  const close = QUOTE_PAIRS[title.charAt(0)];
  if (title.length >= 2 && close && title.endsWith(close)) {
    return title.slice(1, -1).trim();
  }
  return title;
};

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
  return unquoteTitle(firstLine).slice(0, MAX_TITLE_LENGTH).trim();
};
