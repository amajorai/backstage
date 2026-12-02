// TEMPORARY harness stub for Security's keys.ts (not on this branch).
// Keys live in memory; `?keys=anthropic,openai` seeds which ones are saved.
const params = new URLSearchParams(window.location.search);
const saved = new Map<string, string>(
  (params.get("keys") ?? "")
    .split(",")
    .filter(Boolean)
    .map((id) => [id, `harness-${id}`])
);

export const getProviderKey = async (id: string): Promise<string | null> =>
  saved.get(id) ?? null;
export const setProviderKey = async (id: string, key: string): Promise<void> => {
  saved.set(id, key);
};
export const removeProviderKey = async (id: string): Promise<void> => {
  saved.delete(id);
};
export const hasProviderKey = async (id: string): Promise<boolean> =>
  saved.has(id);
export const getProviderKeyForAgentEnv = async (
  id: string
): Promise<string | null> => saved.get(id) ?? null;
