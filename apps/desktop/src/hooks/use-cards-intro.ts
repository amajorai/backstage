import { useLayoutEffect, useState } from "react";

/**
 * Long enough for the last card that waits its turn to finish coming in
 * (11 steps of 40ms, then 350ms; see motion.css).
 */
export const CARDS_INTRO_MS = 900;

/**
 * True for a moment after a list of cards first has something to show. The
 * list puts it on `data-cards-intro`, and while it is set its cards come in
 * one after another (motion.css). Cards that mount later, such as on scroll,
 * just appear. A layout effect, so the first frame never shows the cards
 * before they start to come in.
 */
export function useCardsIntro(ready: boolean): boolean {
  const [playing, setPlaying] = useState(false);

  useLayoutEffect(() => {
    if (!ready) {
      return;
    }
    setPlaying(true);
    const timer = window.setTimeout(() => setPlaying(false), CARDS_INTRO_MS);
    return () => {
      window.clearTimeout(timer);
      setPlaying(false);
    };
  }, [ready]);

  return playing;
}
