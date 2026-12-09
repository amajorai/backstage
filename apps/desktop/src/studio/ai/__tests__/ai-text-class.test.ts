import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { autocapturePropertiesForElement } from "posthog-js/lib/src/autocapture";
import {
  AI_TEXT_CLASS,
  POSTHOG_NO_CAPTURE_CLASS,
} from "@/studio/ai/ai-text-class";

// The real posthog-js autocapture code runs here against a small stand-in for
// the DOM (the fields that code reads), so the test fails when the class is
// dropped from the constant and when a posthog-js update stops honouring it.

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const WORD = "confidential";
const RENDERS_A_WORD = /\{word\.text\}/;

interface FakeElement {
  nodeType: number;
  tagName: string;
  className: string;
  parentNode: FakeElement | null;
  attributes: { name: string; value: string }[];
  childNodes: (FakeElement | { nodeType: number; textContent: string })[];
  getAttribute: (name: string) => string | null;
}

const element = (
  tag: string,
  className: string,
  parent: FakeElement | null,
  text?: string
): FakeElement => {
  const node: FakeElement = {
    nodeType: ELEMENT_NODE,
    tagName: tag.toUpperCase(),
    className,
    parentNode: parent,
    attributes: className ? [{ name: "class", value: className }] : [],
    childNodes: text ? [{ nodeType: TEXT_NODE, textContent: text }] : [],
    getAttribute: (name) => (name === "class" && className ? className : null),
  };
  parent?.childNodes.push(node);
  return node;
};

const page = (): FakeElement => element("body", "", element("html", "", null));

/** What autocapture would send for a click on `target`. */
const captured = (target: FakeElement) =>
  autocapturePropertiesForElement(target as unknown as Element, {
    e: { type: "click" } as Event,
    maskAllElementAttributes: false,
    maskAllText: false,
    elementAttributeIgnoreList: [],
    elementsChainAsString: false,
  });

describe("PostHog exclusion on model text", () => {
  test("the shared class carries PostHog's no-capture class as its own token", () => {
    expect(AI_TEXT_CLASS.split(" ")).toContain(POSTHOG_NO_CAPTURE_CLASS);
    expect(AI_TEXT_CLASS.split(" ")).toContain("bs-ai-text");
  });

  test("without the class, a click on a word sends the word (the leak)", () => {
    const list = element("div", "words", page());
    const word = element("span", "cursor-pointer", list, WORD);
    const result = captured(word);
    expect(result.explicitNoCapture).toBeFalsy();
    expect(result.props.$el_text).toBe(WORD);
  });

  test("with the class on the word, the click sends nothing", () => {
    const list = element("div", "words", page());
    const word = element("span", `${AI_TEXT_CLASS} cursor-pointer`, list, WORD);
    const result = captured(word);
    expect(result.explicitNoCapture).toBe(true);
    expect(JSON.stringify(result)).not.toContain(WORD);
  });

  test("with the class on the panel only, a click on a word inside sends nothing", () => {
    const list = element("div", `${AI_TEXT_CLASS} words`, page());
    const word = element("span", "cursor-pointer", list, WORD);
    const result = captured(word);
    expect(result.explicitNoCapture).toBe(true);
    expect(JSON.stringify(result)).not.toContain(WORD);
  });

  test("a button around model text is captured without that text", () => {
    const button = element("button", "", page(), "Copy");
    element("span", AI_TEXT_CLASS, button, WORD);
    const result = captured(button);
    expect(result.props.$el_text).toBe("Copy");
    expect(JSON.stringify(result)).not.toContain(WORD);
  });
});

describe("where model text is rendered", () => {
  const components = resolve(import.meta.dir, "../../components");
  const sources = readdirSync(components)
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => ({
      name,
      source: readFileSync(join(components, name), "utf8"),
    }));

  test("every component that renders transcript words uses the shared class", () => {
    const rendering = sources.filter(({ source }) =>
      RENDERS_A_WORD.test(source)
    );
    expect(rendering.map(({ name }) => name)).toContain(
      "transcript-word-list.tsx"
    );
    for (const { name, source } of rendering) {
      expect({ name, usesClass: source.includes("AI_TEXT_CLASS") }).toEqual({
        name,
        usesClass: true,
      });
    }
  });

  test("the preview canvas, where captions are drawn, uses the shared class", () => {
    const preview = sources.find(({ name }) => name === "PreviewCanvas.tsx");
    expect(preview?.source).toContain("AI_TEXT_CLASS");
  });
});
