// biome-ignore-all lint/style/useFilenamingConvention: the editor components are PascalCase files; renaming this one pulls its importers into an unrelated change
import { Button } from "@repo/ui/button";
import { Checkbox } from "@repo/ui/checkbox";
import {
  Credenza,
  CredenzaContent,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { Input } from "@repo/ui/input";
import { Label } from "@repo/ui/label";
import { toast } from "@yusufceng1z/ding-react";
import { Link2, Link2Off } from "lucide-react";
import { useState } from "react";
import { click as clickSound, success as successSound } from "@/lib/sounds";

interface CanvasSizeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentSize: { width: number; height: number };
  onApply: (size: { width: number; height: number }) => void;
}

export function CanvasSizeDialog({
  open,
  onOpenChange,
  currentSize,
  onApply,
}: CanvasSizeDialogProps) {
  const [tempSize, setTempSize] = useState(currentSize);
  const [keepAspectRatio, setKeepAspectRatio] = useState(false);
  const aspectRatio = currentSize.width / currentSize.height;

  const handleOpen = (isOpen: boolean) => {
    onOpenChange(isOpen);
    if (isOpen) {
      setTempSize(currentSize);
    }
  };

  return (
    <Credenza onOpenChange={handleOpen} open={open}>
      <CredenzaContent className="sm:max-w-xs">
        <CredenzaHeader>
          <CredenzaTitle>Change Canvas Size</CredenzaTitle>
        </CredenzaHeader>
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <Label className="mb-1.5 block text-xs" htmlFor="canvas-width">
                Width
              </Label>
              <Input
                id="canvas-width"
                max={7680}
                min={1}
                onChange={(e) => {
                  const newWidth = Number(e.target.value);
                  if (keepAspectRatio) {
                    const newHeight = Math.round(newWidth / aspectRatio);
                    setTempSize({ width: newWidth, height: newHeight });
                  } else {
                    setTempSize((prev) => ({ ...prev, width: newWidth }));
                  }
                }}
                type="number"
                value={tempSize.width}
              />
            </div>
            <div className="flex-1">
              <Label className="mb-1.5 block text-xs" htmlFor="canvas-height">
                Height
              </Label>
              <Input
                id="canvas-height"
                max={7680}
                min={1}
                onChange={(e) => {
                  const newHeight = Number(e.target.value);
                  if (keepAspectRatio) {
                    const newWidth = Math.round(newHeight * aspectRatio);
                    setTempSize({ width: newWidth, height: newHeight });
                  } else {
                    setTempSize((prev) => ({ ...prev, height: newHeight }));
                  }
                }}
                type="number"
                value={tempSize.height}
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              checked={keepAspectRatio}
              id="keep-aspect-ratio"
              onCheckedChange={(checked) => {
                clickSound();
                setKeepAspectRatio(checked === true);
              }}
            />
            <Label
              className="flex cursor-pointer items-center gap-1.5 text-xs"
              htmlFor="keep-aspect-ratio"
            >
              {keepAspectRatio ? (
                <Link2 className="size-3.5" />
              ) : (
                <Link2Off className="size-3.5 text-muted-foreground" />
              )}
              Keep aspect ratio
            </Label>
          </div>
        </div>
        <CredenzaFooter>
          <Button
            onClick={() => {
              clickSound();
              onOpenChange(false);
            }}
            variant="ghost"
          >
            Cancel
          </Button>
          <Button
            onClick={() => {
              successSound();
              onApply(tempSize);
              onOpenChange(false);
              toast.success(
                `Canvas resized to ${tempSize.width} × ${tempSize.height}`
              );
            }}
          >
            Apply
          </Button>
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
}
