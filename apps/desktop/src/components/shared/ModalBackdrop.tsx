// biome-ignore-all lint/style/useFilenamingConvention: the shared components are PascalCase files; renaming this one pulls the image editor into the change
import { Credenza, CredenzaContent } from "@repo/ui/credenza";
import { useIsMobile } from "@repo/ui/hooks/use-mobile";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const overlayTones = {
  /** Plain dark overlay, for pickers opened above the editor. */
  dim: "z-60 bg-black/60",
  /** Darker blurred overlay above every other layer. */
  blur: "z-[1100] bg-black/80 backdrop-blur-sm",
} as const;

interface ModalBackdropProps {
  /** The drawer's title on a phone; on a wide screen the panel has its own. */
  title: string;
  onClose: () => void;
  tone: keyof typeof overlayTones;
  /** Classes of the centered panel (size, layout). */
  className: string;
  children: ReactNode;
}

/**
 * Full-screen overlay with a centered panel. Clicking the overlay or pressing
 * Escape closes it; clicks inside the panel do not. On a phone the panel is
 * the app's bottom drawer, which shows the title itself: a header in the
 * children hides there with `in-drawer:hidden`.
 */
export function ModalBackdrop({
  title,
  onClose,
  tone,
  className,
  children,
}: ModalBackdropProps) {
  const isMobile = useIsMobile();

  if (isMobile) {
    return (
      <Credenza
        onOpenChange={(open) => {
          if (!open) {
            onClose();
          }
        }}
        open
      >
        <CredenzaContent title={title}>{children}</CredenzaContent>
      </Credenza>
    );
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a click beside the panel closes it; the panel has its own Close button.
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: as above, the backdrop is not a control.
    <div
      className={cn(
        "fixed inset-0 flex items-center justify-center",
        overlayTones[tone]
      )}
      data-app-layer=""
      onClick={onClose}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: only keeps clicks in the panel from reaching the backdrop. */}
      {/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: as above, the panel is not a control. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: as above, Escape has to reach the backdrop. */}
      <div
        className={cn("rounded-xl border border-border bg-card", className)}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}
