// Carousel copy and layout on the provider chosen for text in Settings > AI.
// Provider routes get a `search_icons` tool and may call it a few times
// before they answer; an agent route gets the same prompt and answers
// without the tool.

import { jsonSchema, tool } from "ai";
import { loadIconResolver } from "@/lib/icon-resolver-lazy";
import { generateFeatureText } from "./text";

const JSON_BLOCK_REGEX = /```json\n([\s\S]*?)\n```/;
const CODE_BLOCK_REGEX = /```\n([\s\S]*?)\n```/;
const MAX_TOOL_STEPS = 6;

// Legacy simple slide format
export interface CarouselSlide {
  backgroundColor?: string;
  content: string;
  textColor?: string;
  title: string;
}

// Konva-compatible layer specification
export interface KonvaLayerSpec {
  cornerRadius?: number;
  emojiKeyword?: string;
  fill?: string;
  fontFamily?: string;
  fontSize?: number;
  fontStyle?: "normal" | "bold" | "italic" | "bold italic";
  height?: number;
  iconColor?: string;
  iconKeyword?: string;
  iconLibrary?: "lucide" | "huge";
  iconSize?: number;
  name: string;
  rotation?: number;
  shapeType?: "rect" | "ellipse";
  stroke?: string;
  strokeWidth?: number;
  text?: string;
  textAlign?: "left" | "center" | "right";
  type: "text" | "shape" | "icon" | "emoji";
  width?: number;
  x: number;
  y: number;
}

export interface CarouselSlideKonva {
  layers: KonvaLayerSpec[];
}

export interface CarouselGeneratorConfig {
  colorScheme: string;
  contentStyles: string[];
  count: number;
  customInstructions?: string;
  mode: "full" | "template";
  tones: string[];
  topic: string;
}

export interface CanvasContext {
  height: number;
  layers: Array<{
    name: string;
    type: string;
    x: number;
    y: number;
    width?: number;
    height?: number;
  }>;
  width: number;
}

const searchIcons = tool({
  description:
    "Search for available icons (Lucide and HugeIcons) by name, keyword, or description.",
  inputSchema: jsonSchema<{ query: string }>({
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "Search query (e.g., 'rocket', 'arrow', 'user')",
      },
    },
    required: ["query"],
    additionalProperties: false,
  }),
  execute: async ({ query }) => {
    const resolver = await loadIconResolver();
    return {
      results: resolver
        .searchIcons(query)
        .map((icon) => ({ name: icon.name, library: icon.library })),
    };
  },
});

const CAROUSEL_TOOLS = { search_icons: searchIcons };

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

// Full Theme Mode with Tool Use
export async function generateCarouselKonvaFull(
  config: CarouselGeneratorConfig,
  canvasWidth: number,
  canvasHeight: number
): Promise<CarouselSlideKonva[]> {
  const toneString =
    config.tones.length > 0 ? config.tones.join(", ") : "Professional";
  const contentStyleString =
    config.contentStyles.length > 0
      ? config.contentStyles.join(", ")
      : "Educational";
  const colorScheme =
    config.colorScheme === "auto"
      ? "choose appropriate colors"
      : config.colorScheme;

  const { getEmojiExamplesForPrompt } = await loadIconResolver();
  const emojiExamples = getEmojiExamplesForPrompt();

  const system = `You are a social media design expert. Generate a ${config.count}-slide carousel about "${config.topic}".

CRITICAL: Search for icons using 'search_icons("keyword")' when the tool is available. It covers Lucide and HugeIcons.
Do not guess icon names. Use the library field returned by the tool (it will be "lucide" or "huge").

DESIGN REQUIREMENTS:
- Canvas size: ${canvasWidth}x${canvasHeight} pixels
- Tone: ${toneString}
- Styling: ${contentStyleString}
- Colors: ${colorScheme}
${config.customInstructions ? `- Instructions: ${config.customInstructions}` : ""}

OUTPUT FORMAT:
Return a JSON array where each object represents a slide with a "layers" array.
Each layer object must have:
- type: "text" | "shape" | "icon" | "emoji"
- name: descriptive string
- x, y, width, height: numbers
- (for text) text, fontSize, fontFamily, fill, textAlign
- (for shapes) shapeType, fill, stroke, cornerRadius
- (for icons) iconKeyword (name from tool), iconLibrary ("lucide" or "huge" from tool), iconColor, iconSize
- (for emojis) emojiKeyword (from Fluent Emojis: ${emojiExamples})

LAYOUT GUIDELINES:
1. Always start with a background shape layer matching canvas size.
2. Use decent padding (40px+).
3. Ensure high contrast for text.
4. Use 1-2 relevant icons/emojis per slide.
5. Create a cohesive story across slides.
`;

  const text = await generateFeatureText({
    system,
    prompt: `Generate the ${config.count} slides JSON. Search for icons as needed.`,
    tools: CAROUSEL_TOOLS,
    maxSteps: MAX_TOOL_STEPS,
  });
  return parseSlides(text);
}

// Template Mode (tool use optional but available)
export async function generateCarouselKonvaTemplate(
  config: CarouselGeneratorConfig,
  canvasContext: CanvasContext,
  pageCount: number
): Promise<CarouselSlideKonva[]> {
  const existingLayersDescription = canvasContext.layers
    .map((l) => `- ${l.name} (${l.type}): pos (${l.x},${l.y})`)
    .join("\n");

  const system = `You are a social media editor. Update content for a ${pageCount}-slide carousel obeying the EXISTING TEMPLATE layout.

TEMPLATE LAYERS:
${existingLayersDescription}

TOPIC: "${config.topic}"
TONE: ${config.tones.join(", ")}
STYLE: ${config.contentStyles.join(", ")}
${config.customInstructions ? `INSTRUCTIONS: ${config.customInstructions}` : ""}

TASK:
1. Update text layers with new content about the topic.
2. If there are generic icon layers (e.g. "Icon"), use the 'search_icons' tool (when available) to find a relevant replacement icon name.
3. Keep positions unchanged.

OUTPUT:
JSON array of slides. Each slide contains a "layers" array with updates:
- name: exact match from template
- text: new string
- iconKeyword: new icon name
- iconLibrary: "lucide" or "huge"
- fill: new color (optional)
`;

  const text = await generateFeatureText({
    system,
    prompt: "Generate the updates JSON.",
    tools: CAROUSEL_TOOLS,
    maxSteps: MAX_TOOL_STEPS,
  });
  return parseSlides(text);
}
