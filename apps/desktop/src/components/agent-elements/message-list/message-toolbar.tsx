import { IconCheck, IconCopy } from "@tabler/icons-react";
import { useRef, useState } from "react";
import { cn } from "../utils/cn";

function CopyButton({
  text,
  onCopied,
}: {
  text: string;
  onCopied?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);

  const handleCopy = () => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    if (copiedTimerRef.current) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copiedTimerRef.current = null;
    }, 2000);
    onCopied?.();
  };
  return (
    <button
      className={cn(
        "flex size-6 items-center justify-center rounded-md transition-[background-color,opacity,transform] duration-150 ease-out active:scale-[0.97]",
        "bg-transparent opacity-50 hover:bg-an-foreground/10 hover:opacity-100"
      )}
      onClick={handleCopy}
      onMouseDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => {
        event.stopPropagation();
      }}
      tabIndex={-1}
      type="button"
    >
      <div className="relative h-3.5 w-3.5">
        <IconCopy
          className={cn(
            "absolute inset-0 h-3.5 w-3.5 text-an-foreground-muted transition-[opacity,transform] duration-150 ease-out",
            copied ? "scale-50 opacity-0" : "scale-100 opacity-100"
          )}
        />
        <IconCheck
          className={cn(
            "absolute inset-0 h-3.5 w-3.5 text-an-foreground-muted transition-[opacity,transform] duration-150 ease-out",
            copied ? "scale-100 opacity-100" : "scale-50 opacity-0"
          )}
        />
      </div>
    </button>
  );
}

export function MessageToolbar({
  text,
  timestamp,
  heightClass,
  hoverClass,
  isVisible,
  alignClass,
  onCopied,
}: {
  text?: string;
  timestamp?: string;
  heightClass: string;
  hoverClass: string;
  isVisible: boolean;
  alignClass: string;
  onCopied?: () => void;
}) {
  return (
    <div
      className={cn(
        "pointer-events-none flex items-center gap-1 pt-1 text-an-foreground-muted/70 text-xs opacity-0 transition-opacity duration-100",
        heightClass,
        alignClass,
        hoverClass,
        isVisible && "pointer-events-auto opacity-100"
      )}
      onMouseDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {timestamp && <span>{timestamp}</span>}
      {text && <CopyButton onCopied={onCopied} text={text} />}
    </div>
  );
}
