// The user's Hugging Face token (for the gated BRIA RMBG-2.0 model).
//
// It is kept in the OS key store by Rust (`src-tauri/src/hf/token.rs`). The
// window can save a new one, remove it and ask whether one is saved; it can
// never read it back. Rust sends it to Hugging Face for its own downloads.

import { invoke } from "@tauri-apps/api/core";
import { toHfError } from "@/lib/hf-download";
import { logger } from "@/lib/logger";

export async function setHfToken(token: string): Promise<void> {
  const trimmed = token.trim();
  if (!trimmed) {
    await removeHfToken();
    return;
  }
  try {
    await invoke("hf_token_save", { token: trimmed });
  } catch (error) {
    logger.error({ err: error }, "Failed to save HuggingFace token");
    throw toHfError(error);
  }
}

export async function removeHfToken(): Promise<void> {
  try {
    await invoke("hf_token_remove");
  } catch (error) {
    logger.error({ err: error }, "Failed to remove HuggingFace token");
    throw toHfError(error);
  }
}

export async function hasHfToken(): Promise<boolean> {
  try {
    return await invoke<boolean>("hf_token_status");
  } catch (error) {
    logger.error({ err: error }, "Failed to check HuggingFace token");
    return false;
  }
}
