import {
  createContext,
  createElement,
  type ReactNode,
  useContext,
  useMemo,
} from "react";
import { useStore } from "zustand";
import { editorStoreForTab } from "@/stores/editor-store-registry";
import type { EditorState, EditorStore } from "@/stores/use-editor-store";

// React binding of the per-tab editor stores: every image tab's editor tree
// sits in an `EditorStoreProvider`, and the hooks below read that tab's store.
// Outside a provider they throw, so no component can reach the wrong image.

interface EditorPane {
  tabId: string;
  store: EditorStore;
}

const EditorStoreContext = createContext<EditorPane | null>(null);

interface EditorStoreProviderProps {
  tabId: string;
  children: ReactNode;
}

/** Gives the editor tree of one image tab that tab's store. */
export const EditorStoreProvider = ({
  tabId,
  children,
}: EditorStoreProviderProps) => {
  const value = useMemo<EditorPane>(
    () => ({ tabId, store: editorStoreForTab(tabId) }),
    [tabId]
  );
  return createElement(EditorStoreContext.Provider, { value }, children);
};

const useEditorPane = (): EditorPane => {
  const pane = useContext(EditorStoreContext);
  if (!pane) {
    throw new Error("useEditorStore must be used inside EditorStoreProvider");
  }
  return pane;
};

/** The store of the surrounding image tab, for reads in handlers and timers. */
export const useEditorStoreApi = (): EditorStore => useEditorPane().store;

/** The image tab the surrounding editor belongs to. */
export const useEditorTabId = (): string => useEditorPane().tabId;

/**
 * Subscribes to the store of the surrounding image tab. Without a selector it
 * returns the whole state (re-renders on every change).
 */
export function useEditorStore(): EditorState;
export function useEditorStore<T>(selector: (state: EditorState) => T): T;
export function useEditorStore<T>(
  selector?: (state: EditorState) => T
): T | EditorState {
  const store = useEditorStoreApi();
  return useStore(
    store,
    selector ?? ((state: EditorState) => state as unknown as T)
  );
}
