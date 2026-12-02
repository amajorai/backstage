import { useEffect, useRef, useState } from "react";

/** Scripted "user is typing" demo shown in the input bar instead of the textarea. */
export type TypingAnimationConfig = {
  text: string;
  duration: number;
  image?: string;
  isActive: boolean;
  onComplete: () => void;
};

const DEFAULT_DURATION = 2000;

/**
 * Plays a typing animation: shows the image after 10% of the duration, types
 * the text over the next 70%, then calls onComplete.
 */
export function useInputTyping(config: TypingAnimationConfig | undefined) {
  const isActive = config?.isActive ?? false;
  const text = config?.text ?? "";
  const duration = config?.duration ?? DEFAULT_DURATION;
  const [visibleChars, setVisibleChars] = useState(0);
  const [showImage, setShowImage] = useState(false);
  const onCompleteRef = useRef(config?.onComplete);
  onCompleteRef.current = config?.onComplete;

  useEffect(() => {
    if (!isActive) {
      setVisibleChars(0);
      setShowImage(false);
      return;
    }

    const imageDelay = duration * 0.1;
    const typingStart = duration * 0.15;
    const typingDuration = duration * 0.7;
    const charInterval = typingDuration / text.length;
    const sendDelay = duration * 0.15;
    const timers: ReturnType<typeof setTimeout>[] = [];

    timers.push(setTimeout(() => setShowImage(true), imageDelay));
    for (let i = 0; i < text.length; i++) {
      timers.push(
        setTimeout(() => setVisibleChars(i + 1), typingStart + charInterval * i)
      );
    }
    timers.push(
      setTimeout(
        () => onCompleteRef.current?.(),
        typingStart + typingDuration + sendDelay
      )
    );

    return () => timers.forEach(clearTimeout);
  }, [isActive, text, duration]);

  return {
    isTyping: isActive,
    displayedText: text.slice(0, visibleChars),
    image: isActive && showImage ? config?.image : undefined,
  };
}
