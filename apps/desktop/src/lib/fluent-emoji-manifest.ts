// Microsoft Fluent Emoji manifest - categories and emoji names
// Emojis are loaded from GitHub CDN: https://raw.githubusercontent.com/Tarikul-Islam-Anik/Animated-Fluent-Emojis/master/Emojis/

import { activitiesTravelCategories } from "./fluent-emoji-manifest/activities-travel";
import { animalsFoodCategories } from "./fluent-emoji-manifest/animals-food";
import { objectsSymbolsCategories } from "./fluent-emoji-manifest/objects-symbols";
import { peopleCategories } from "./fluent-emoji-manifest/people";
import type { FluentEmojiCategory } from "./fluent-emoji-manifest/types";

export type { FluentEmojiCategory } from "./fluent-emoji-manifest/types";

export const FLUENT_EMOJI_BASE_URL =
  "https://raw.githubusercontent.com/Tarikul-Islam-Anik/Animated-Fluent-Emojis/master/Emojis";

// Category data lives in ./fluent-emoji-manifest/, one module per pair of groups.
export const fluentEmojiCategories: FluentEmojiCategory[] = [
  ...peopleCategories,
  ...animalsFoodCategories,
  ...activitiesTravelCategories,
  ...objectsSymbolsCategories,
];

// Helper to get the URL for an emoji
export function getFluentEmojiUrl(folder: string, emojiName: string): string {
  const encodedName = encodeURIComponent(emojiName);
  return `${FLUENT_EMOJI_BASE_URL}/${encodeURIComponent(folder)}/${encodedName}.png`;
}

// Get all emojis flattened with their metadata
export function getAllFluentEmojis(): Array<{
  name: string;
  category: string;
  folder: string;
}> {
  const emojis: Array<{ name: string; category: string; folder: string }> = [];
  for (const category of fluentEmojiCategories) {
    for (const emoji of category.emojis) {
      emojis.push({
        name: emoji,
        category: category.name,
        folder: category.folder,
      });
    }
  }
  return emojis;
}
