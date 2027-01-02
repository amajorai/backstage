/**
 * The text of the tabs while the mark passes under it, for a mark that needs
 * another text colour than the bar (data-ink on the mark; tab-slide.ts).
 */
export function createTabInk(mark: () => HTMLElement | null) {
  let held: Animation[] = [];
  /** The colours of the tabs when nothing moves. */
  let rest = new Map<string, string>();
  /** The colours a slide starts from. */
  let from: Map<string, string> | null = null;

  const button = (tab: string) =>
    mark()?.parentElement?.querySelector(`[data-tab="${CSS.escape(tab)}"]`);

  function read() {
    const el = mark();
    const all =
      el && "ink" in el.dataset
        ? (el.parentElement?.querySelectorAll<HTMLElement>("[data-tab]") ?? [])
        : [];
    return new Map(
      [...all].map((tab) => [
        tab.dataset.tab ?? "",
        getComputedStyle(tab).color,
      ])
    );
  }

  /** Lets the tabs have their own colours again. */
  function drop() {
    for (const each of held) {
      each.cancel();
    }
    held = [];
  }

  function hold(tab: string, start: string, end: string, share: number) {
    const ink = button(tab)?.animate([{ color: start }, { color: end }], {
      duration: 1000,
      fill: "both",
    });
    if (ink) {
      ink.pause();
      ink.currentTime = share * 1000;
      held.push(ink);
    }
  }

  return {
    drop,
    /** The mark is this share of the way from one tab to the other. */
    mix(tab: string, other: string | null, share: number) {
      drop();
      const on = rest.get(tab);
      const off = other === null ? undefined : rest.get(other);
      if (other !== null && on && off) {
        hold(tab, on, off, share);
        hold(other, off, on, share);
      }
    },
    /** A finger starts to move the content. */
    rest() {
      rest = read();
    },
    /** Runs the text to its colours at rest; the animations it took. */
    settle(timing: KeyframeAnimationOptions) {
      const start = from ?? read();
      from = null;
      drop();
      return [...read()].flatMap(([tab, end]) => {
        const color = start.get(tab);
        const ink =
          color && color !== end
            ? button(tab)?.animate([{ color }, { color: end }], timing)
            : undefined;
        return ink ? [ink] : [];
      });
    },
    /** Another tab opens now: its slide starts from these colours. */
    start() {
      from = read();
    },
  };
}
