// Live microphone level for meters. The level is handed to a callback on
// every animation frame instead of React state, so a meter updates its own
// DOM without re-rendering the dialog sixty times a second.
//
// The AudioContext only reads the stream; it never stops its tracks (the
// recorder store owns them) and it is closed when the stream changes or the
// meter unmounts.

import { useEffect, useRef } from "react";
import { meterLevel } from "@/studio/recorder/recording-math";

const FFT_SIZE = 1024;
/** How fast the shown level falls back after a peak (per frame). */
const DECAY_PER_FRAME = 0.88;

export const useAudioLevel = (
  stream: MediaStream | null,
  onLevel: (level: number) => void
): void => {
  const onLevelRef = useRef(onLevel);
  onLevelRef.current = onLevel;

  useEffect(() => {
    const hasAudio = (stream?.getAudioTracks().length ?? 0) > 0;
    if (!(stream && hasAudio) || typeof AudioContext === "undefined") {
      onLevelRef.current(0);
      return;
    }
    const context = new AudioContext();
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = FFT_SIZE;
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let shown = 0;
    let frame = 0;

    const tick = (): void => {
      analyser.getFloatTimeDomainData(samples);
      const level = meterLevel(samples);
      shown = Math.max(level, shown * DECAY_PER_FRAME);
      onLevelRef.current(shown);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      source.disconnect();
      context.close().catch(() => undefined);
      onLevelRef.current(0);
    };
  }, [stream]);
};
