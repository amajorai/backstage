import type { Shortcut } from "@/lib/shortcut-match";

/**
 * The arrow keys walk through the `count` generated images, unless `isTaken`
 * says at the press that they do something else.
 */
export function imageArrowKeys(
  count: number,
  setViewingIndex: (next: (index: number) => number) => void,
  isTaken: () => boolean = () => false
): Shortcut[] {
  const step = (keys: string[], by: number): Shortcut => ({
    keys,
    plain: true,
    run: () => {
      if (!isTaken()) {
        setViewingIndex((i) => Math.min(count - 1, Math.max(0, i + by)));
      }
    },
    when: count > 1,
  });
  return [
    step(["ArrowLeft", "ArrowUp"], -1),
    step(["ArrowRight", "ArrowDown"], 1),
  ];
}
