import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  EditorStoreProvider,
  useEditorStore,
  useEditorStoreApi,
  useEditorTabId,
} from "@/stores/editor-store-context";
import {
  disposeEditorStore,
  editorStoreForTab,
} from "@/stores/editor-store-registry";
import type { EditorStore } from "@/stores/use-editor-store";

afterEach(() => {
  disposeEditorStore("tab-a");
  disposeEditorStore("tab-b");
});

describe("EditorStoreProvider", () => {
  test("each editor tree reads the store of its own tab", () => {
    const seen: { tabId: string; store: EditorStore; pageIndex: number }[] =
      [];
    const Probe = () => {
      seen.push({
        tabId: useEditorTabId(),
        store: useEditorStoreApi(),
        pageIndex: useEditorStore((state) => state.activePageIndex),
      });
      return null;
    };

    renderToStaticMarkup(
      <>
        <EditorStoreProvider tabId="tab-a">
          <Probe />
        </EditorStoreProvider>
        <EditorStoreProvider tabId="tab-b">
          <Probe />
        </EditorStoreProvider>
      </>
    );

    // A server render reads each store's initial state, so the selector
    // result is the first page of both tabs.
    expect(seen.map((s) => [s.tabId, s.pageIndex])).toEqual([
      ["tab-a", 0],
      ["tab-b", 0],
    ]);
    expect(seen[0]?.store).toBe(editorStoreForTab("tab-a"));
    expect(seen[1]?.store).toBe(editorStoreForTab("tab-b"));
  });

  test("without a selector the hook gives the whole state", () => {
    let pages = -1;
    const Probe = () => {
      pages = useEditorStore().pages.length;
      return null;
    };
    renderToStaticMarkup(
      <EditorStoreProvider tabId="tab-a">
        <Probe />
      </EditorStoreProvider>
    );
    expect(pages).toBe(editorStoreForTab("tab-a").getState().pages.length);
  });

  test("outside a provider the hooks throw instead of reaching another tab", () => {
    const Lost = () => {
      useEditorTabId();
      return null;
    };
    expect(() => renderToStaticMarkup(<Lost />)).toThrow(
      "useEditorStore must be used inside EditorStoreProvider"
    );
  });
});
