import { click } from "@/lib/sounds";

/** Wraps an action so that it plays the click sound before it runs. */
export function withClickSound(action: () => void): () => void {
  return () => {
    click();
    action();
  };
}
