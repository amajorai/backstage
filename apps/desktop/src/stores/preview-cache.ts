/** Map of item id to preview URL kept next to an item list in the project stores. */
export type PreviewCache = Map<string, string>;

type ListWithPreviews<K extends string, T> = { [P in K]: T[] } & {
  previewCache: PreviewCache;
};

/** State patch that drops `ids` from the list under `key` and from the preview cache. */
export function removeItemsAndPreviews<
  K extends string,
  T extends { id: string },
>(
  state: ListWithPreviews<K, T>,
  key: K,
  ids: Iterable<string>
): ListWithPreviews<K, T> {
  const drop = new Set(ids);
  const previewCache = new Map(state.previewCache);
  for (const id of drop) {
    previewCache.delete(id);
  }
  return {
    [key]: state[key].filter((item) => !drop.has(item.id)),
    previewCache,
  } as ListWithPreviews<K, T>;
}

/** Copy of `cache` with `id` set to `url`. */
export function withPreview(
  cache: PreviewCache,
  id: string,
  url: string
): PreviewCache {
  return new Map(cache).set(id, url);
}

/**
 * Builds a store's `loadPreviewForId`: answers from the cache, otherwise loads
 * the preview and caches it when one exists.
 */
export function createPreviewLoader(
  get: () => { previewCache: PreviewCache },
  set: (
    fn: (state: { previewCache: PreviewCache }) => {
      previewCache: PreviewCache;
    }
  ) => void,
  load: (id: string) => Promise<string | null>
): (id: string) => Promise<string | null> {
  return async (id) => {
    const cached = get().previewCache.get(id);
    if (cached) {
      return cached;
    }
    const url = await load(id);
    if (url) {
      set((state) => ({
        previewCache: withPreview(state.previewCache, id, url),
      }));
    }
    return url;
  };
}
