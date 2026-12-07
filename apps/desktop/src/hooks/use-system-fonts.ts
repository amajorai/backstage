import { useCallback, useEffect, useState } from "react";
import {
  FALLBACK_FONTS,
  loadSystemFonts,
  peekSystemFonts,
  reloadSystemFonts,
} from "@/lib/system-fonts";

/**
 * The installed font families for a font list. They are read when the first
 * list appears (the text properties of a selected text layer), not at app
 * start, and then shared by every list. `refresh` reads them again and
 * rejects when that fails.
 */
export const useSystemFonts = () => {
  const [fonts, setFonts] = useState<readonly string[]>(
    () => peekSystemFonts() ?? FALLBACK_FONTS
  );

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      const families = await loadSystemFonts();
      if (mounted) {
        setFonts(families);
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    const families = await reloadSystemFonts();
    setFonts(families);
    return families;
  }, []);

  return { fonts, refresh };
};
