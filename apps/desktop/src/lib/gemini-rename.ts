import { GoogleGenerativeAI } from "@google/generative-ai";
import { inlineImage } from "@/lib/inline-image";

const MODEL = "gemini-flash-lite-latest";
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
export function unquoteTitle(text: string): string {
  const title = text.trim();
  const close = QUOTE_PAIRS[title.charAt(0)];
  if (title.length >= 2 && close && title.endsWith(close)) {
    return title.slice(1, -1).trim();
  }
  return title;
}

export async function generateThumbnailName(
  apiKey: string,
  imageDataUrl: string
): Promise<string> {
  const ai = new GoogleGenerativeAI(apiKey);
  const model = ai.getGenerativeModel({ model: MODEL });

  const result = await model.generateContent([
    { inlineData: inlineImage(imageDataUrl, "image/webp") },
    "Generate a concise, descriptive title for this YouTube thumbnail image. Return ONLY the title text, nothing else. Max 60 characters.",
  ]);

  return unquoteTitle(result.response.text());
}
