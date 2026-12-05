// The font list of the demo. The desktop app lists the fonts installed on the
// computer; a web page asking for those shows a permission prompt, so the demo
// answers with the fonts it ships (see fonts.css) and a few that most
// systems have.
import "../fonts.css";

const DEMO_FONTS = [
  "Bricolage Grotesque",
  "Instrument Sans",
  "Arial",
  "Courier New",
  "Georgia",
  "Helvetica",
  "Impact",
  "Times New Roman",
  "Verdana",
];

export const installDemoFonts = (): void => {
  Object.defineProperty(window, "queryLocalFonts", {
    configurable: true,
    value: () =>
      Promise.resolve(
        DEMO_FONTS.map((family) => ({ family, fullName: family }))
      ),
  });
};

/**
 * Fetches the shipped fonts before the app draws. A canvas does not wait for
 * a web font, so text drawn before it arrives would stay in a fallback font.
 */
export const loadDemoFonts = async (): Promise<void> => {
  await Promise.all(
    ["Bricolage Grotesque", "Instrument Sans"].map((family) =>
      document.fonts.load(`700 16px "${family}"`).catch(() => undefined)
    )
  );
};
