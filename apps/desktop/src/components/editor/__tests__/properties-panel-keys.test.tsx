import { describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Layer } from "@/stores/use-editor-store";
import {
  imageLayer,
  rectLayer,
  textLayer,
} from "@/test-support/editor-layers";

// The sounds module reads the app settings store, which needs a window; its
// names come from one destructured `export const { ... } = createSounds(...)`
const soundNames = (
  readFileSync(
    new URL("../../../lib/sounds.ts", import.meta.url),
    "utf8"
  ).match(/export const \{([^}]*)\}/)?.[1] ?? ""
)
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean);
mock.module("@/lib/sounds", () =>
  Object.fromEntries(soundNames.map((name) => [name, () => undefined]))
);

const { PropertiesPanel } = await import("@/components/editor/PropertiesPanel");
const { EditorStoreProvider } = await import("@/stores/editor-store-context");
const { editorStoreForTab } = await import("@/stores/editor-store-registry");

/** Keys of the panel's section list, as React reconciles them. */
const sectionKeys = (layers: Layer[], activeLayerIds: string[]): string[] => {
  const tabId = `keys-${Math.random()}`;
  const store = editorStoreForTab(tabId);
  store.setState({
    pages: [{ id: "p", layers }],
    activePageIndex: 0,
    layers,
    activeLayerIds,
  });
  // A server render reads the store's initial state; make that the loaded one
  store.getInitialState = store.getState;
  let panel: ReactElement | null = null;
  const Probe = () => {
    // Runs the panel's render (hooks included) inside this component
    panel = PropertiesPanel() as ReactElement;
    return null;
  };
  renderToStaticMarkup(
    <EditorStoreProvider tabId={tabId}>
      <Probe />
    </EditorStoreProvider>
  );
  const root = panel as ReactElement<{ children: ReactNode }> | null;  const body = Children.toArray(root?.props.children).find(
    (c): c is ReactElement<{ children: ReactNode }> =>
      isValidElement(c) && Children.count((c.props as { children?: ReactNode }).children) > 1
  );
  // Children.toArray prefixes keys (".$key"); only explicit keys matter here
  return Children.toArray(body?.props.children)
    .filter(isValidElement)
    .map((c) => String(c.key))
    .filter((k) => k.startsWith(".$"));
};

const duplicates = (keys: string[]) =>
  keys.filter((k, i) => keys.indexOf(k) !== i);

// Two sections with one key made React keep stale Position blocks: every new
// selection stacked another Arrange / Position block in the panel
describe("Properties panel section keys", () => {
  test("a selected shape has one Position block and one Shape block", () => {
    const keys = sectionKeys([rectLayer("r")], ["r"]);
    expect(keys.length).toBeGreaterThanOrEqual(2);
    expect(duplicates(keys)).toEqual([]);
  });

  test("a selected photo", () => {
    expect(duplicates(sectionKeys([imageLayer("p")], ["p"]))).toEqual([]);
  });

  test("a selected text", () => {
    expect(duplicates(sectionKeys([textLayer("t")], ["t"]))).toEqual([]);
  });
});
