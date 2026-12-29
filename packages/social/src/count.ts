import type { Network } from "./networks";

/** X and Mastodon count every link as this many characters. */
const LINK_LENGTH = 23;
const LINK = /https?:\/\/[^\s<>"]+/gi;
// X also turns a bare address into a link. These endings cover the usual ones.
const BARE_LINK =
  /(^|[^\w@./-])((?:[a-z0-9-]+\.)+(?:com|org|net|io|ai|app|dev|co|me|tv|gg|xyz|info|news|shop|site|online|video|de|uk|fr|sg|us|eu)(?![\w-])(?:\/[^\s<>"]*)?)/gi;
const LINK_END = /[.,;:!?'")\]]+$/;
// A Mastodon mention of somebody on another server counts without the server.
const REMOTE_MENTION = /(^|[^\w/])(@\w+)@[\w.-]+\w/g;
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;

const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });

/** What a person sees as one character, however many code points it takes. */
function graphemes(text: string): string[] {
  return Array.from(segmenter.segment(text), (part) => part.segment);
}

/** The text without the sentence's punctuation after a link. */
export function trimLink(link: string): string {
  return link.replace(LINK_END, "");
}

/** Every web address in the text and where it starts. */
export function findLinks(text: string): { index: number; url: string }[] {
  return Array.from(text.matchAll(LINK), (match) => ({
    index: match.index,
    url: trimLink(match[0]),
  }));
}

function shortenLinks(text: string): { links: number; rest: string } {
  let links = 0;
  const rest = text.replace(LINK, (match) => {
    links += 1;
    return match.slice(trimLink(match).length);
  });
  return { links, rest };
}

/** X weighs Latin, Greek, Cyrillic and the like as 1, all else as 2. */
function xWeight(code: number): number {
  const single =
    code <= 4351 ||
    (code >= 8192 && code <= 8205) ||
    (code >= 8208 && code <= 8223) ||
    (code >= 8242 && code <= 8247);
  return single ? 1 : 2;
}

function countForX(text: string): number {
  const first = shortenLinks(text.normalize("NFC"));
  let links = first.links;
  const rest = first.rest.replace(BARE_LINK, (_match, before: string) => {
    links += 1;
    return before;
  });
  let total = links * LINK_LENGTH;
  for (const part of graphemes(rest)) {
    if (EMOJI.test(part)) {
      total += 2;
      continue;
    }
    for (const point of part) {
      total += xWeight(point.codePointAt(0) ?? 0);
    }
  }
  return total;
}

function countForMastodon(text: string): number {
  const { links, rest } = shortenLinks(text);
  const short = rest.replace(REMOTE_MENTION, "$1$2");
  return links * LINK_LENGTH + graphemes(short).length;
}

/** The length of a caption the way the network itself counts it. */
export function countText(network: Network, text: string): number {
  switch (network) {
    case "x":
      return countForX(text);
    case "mastodon":
      return countForMastodon(text);
    case "linkedin":
      return text.length;
    default:
      return graphemes(text).length;
  }
}

export function countBytes(text: string): number {
  return new TextEncoder().encode(text).length;
}
