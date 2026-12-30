import { useEffect, useRef, useState } from "react";

/** Whether Alt and Shift are held down now. */
export function useHeldKeys() {
  const isAltRef = useRef(false);
  const [isShift, setIsShift] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      isAltRef.current = e.altKey;
      setIsShift(e.shiftKey);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    };
  }, []);
  return { isAltRef, isShift };
}
