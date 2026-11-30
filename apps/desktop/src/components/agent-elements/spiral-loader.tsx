"use client";

import Lottie, { type LottieRefCurrentProps } from "lottie-react";
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { spiralFastData, spiralSlowData } from "./spiral-loader-data";
import { cn } from "./utils/cn";

const FAST_REPEATS = 4;
const SLOW_REPEATS = 2;

export type SpiralLoaderProps = {
  size?: number;
  className?: string;
};

export function SpiralLoader({ size = 16, className }: SpiralLoaderProps) {
  const [isMounted, setIsMounted] = useState(false);
  const [phase, setPhase] = useState<"fast" | "slow">("fast");
  const repeatCountRef = useRef(0);
  const fastRef = useRef<LottieRefCurrentProps | null>(null);
  const slowRef = useRef<LottieRefCurrentProps | null>(null);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const startFastPhase = useCallback(() => {
    repeatCountRef.current = 0;
    setPhase("fast");
    slowRef.current?.stop();
    fastRef.current?.goToAndPlay(0, true);
  }, []);

  const startSlowPhase = useCallback(() => {
    repeatCountRef.current = 0;
    setPhase("slow");
    fastRef.current?.stop();
    slowRef.current?.goToAndPlay(0, true);
  }, []);

  const handleFastComplete = useCallback(() => {
    repeatCountRef.current += 1;
    if (repeatCountRef.current < FAST_REPEATS) {
      fastRef.current?.goToAndPlay(0, true);
    } else {
      startSlowPhase();
    }
  }, [startSlowPhase]);

  const handleSlowComplete = useCallback(() => {
    repeatCountRef.current += 1;
    if (repeatCountRef.current < SLOW_REPEATS) {
      slowRef.current?.goToAndPlay(0, true);
    } else {
      startFastPhase();
    }
  }, [startFastPhase]);

  if (!isMounted) {
    return null;
  }
  // The app toggles dark mode via a `dark` class on <html> (see the settings
  // store) rather than next-themes, so read it directly. The light spiral art
  // is inverted outside dark mode for contrast.
  const needsInvert = !document.documentElement.classList.contains("dark");

  return (
    <div
      className={cn("relative shrink-0", className)}
      style={{ width: size, height: size }}
    >
      <SpiralPhaseLayer
        animationData={spiralFastData}
        autoplay={true}
        invert={needsInvert}
        lottieRef={fastRef}
        onComplete={handleFastComplete}
        visible={phase === "fast"}
      />
      <SpiralPhaseLayer
        animationData={spiralSlowData}
        autoplay={false}
        invert={needsInvert}
        lottieRef={slowRef}
        onComplete={handleSlowComplete}
        visible={phase === "slow"}
      />
    </div>
  );
}

interface SpiralPhaseLayerProps {
  animationData: typeof spiralFastData;
  autoplay: boolean;
  invert: boolean;
  lottieRef: RefObject<LottieRefCurrentProps | null>;
  onComplete: () => void;
  visible: boolean;
}

/** One phase of the spiral, stacked over the other and faded in when active. */
function SpiralPhaseLayer({
  animationData,
  autoplay,
  invert,
  lottieRef,
  onComplete,
  visible,
}: SpiralPhaseLayerProps) {
  return (
    <div
      className={cn(
        "absolute inset-0 transition-opacity duration-75",
        invert && "invert",
        visible ? "opacity-100" : "opacity-0"
      )}
    >
      <Lottie
        animationData={animationData}
        autoplay={autoplay}
        loop={false}
        lottieRef={lottieRef}
        onComplete={onComplete}
        style={{ width: "100%", height: "100%" }}
      />
    </div>
  );
}
