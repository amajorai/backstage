// Session names. A new session starts with the default name and is named
// after its first prompt when its first images land, unless the user named
// it first. Pure, so it is unit-tested (`__tests__/ai-project-title.test.ts`).

/** The name a session gets when it is created. */
export const DEFAULT_SESSION_NAME = "Untitled AI Session";

/** Longest name made from a prompt, in characters. */
const MAX_TITLE = 48;

const SPACES = /\s+/g;
const TRAILING_PUNCTUATION = /[\s,.;:!?-]+$/;

/**
 * A short session name from a prompt: its first line, cut at a word near
 * 48 characters, without trailing punctuation, first letter capitalised.
 * Empty when the prompt has no text.
 */
export const titleFromPrompt = (prompt: string): string => {
  const firstLine = prompt.trim().split("\n")[0] ?? "";
  const text = firstLine.replace(SPACES, " ").trim();
  if (!text) {
    return "";
  }
  let title = text;
  if (text.length > MAX_TITLE) {
    const cut = text.slice(0, MAX_TITLE);
    const lastSpace = cut.lastIndexOf(" ");
    title = lastSpace > MAX_TITLE / 2 ? cut.slice(0, lastSpace) : cut;
  }
  title = title.replace(TRAILING_PUNCTUATION, "");
  return title.charAt(0).toUpperCase() + title.slice(1);
};

/**
 * The name a session should take once a generation with `prompt` is saved
 * in it, or null when it keeps its name (the user named it, or the prompt
 * has no text).
 */
export const autoTitleFor = (
  currentName: string,
  prompt: string
): string | null => {
  if (currentName !== DEFAULT_SESSION_NAME) {
    return null;
  }
  return titleFromPrompt(prompt) || null;
};
