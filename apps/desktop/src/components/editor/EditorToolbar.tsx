import { buttonVariants } from "@repo/ui/button";
import {
  DropDrawer,
  DropDrawerContent,
  DropDrawerItem,
  DropDrawerTrigger,
} from "@repo/ui/dropdrawer";
import {
  Bot,
  Building2,
  Crop,
  Eraser,
  ImageDown,
  ImagePlus,
  Lasso,
  Maximize2,
  MousePointer,
  PaintBucket,
  Paintbrush,
  Pipette,
  Redo2,
  Scissors,
  Shapes,
  Smile,
  Sparkles,
  Type,
  Undo2,
  Wand2,
  Zap,
} from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { RELEASE_FEATURES } from "@/lib/release-features";
import * as sounds from "@/lib/sounds";
import {
  useEditorStore,
  useEditorStoreApi,
} from "@/stores/editor-store-context";
import { LogoPicker } from "./LogoPicker";
import { GatedTool, GatedToolButton, ToolButton } from "./toolbar/tool-button";

// The polygon entries of the Add Shape menu, in menu order
const POLYGON_SHAPES = [
  { label: "Triangle", sides: 3 },
  { label: "Diamond", sides: 4 },
  { label: "Pentagon", sides: 5 },
  { label: "Hexagon", sides: 6 },
  { label: "Octagon", sides: 8 },
] as const;

// The picker renders every Lucide and HugeIcons glyph; load it on first open.
const IconPicker = lazy(() =>
  import("./IconPicker").then((m) => ({ default: m.IconPicker }))
);

/** The entries of the Upscale menu, in menu order. */
const UPSCALE_CHOICES = [
  { label: "2× Photo", model: "realesrgan-x4plus", scale: 2 },
  { label: "4× Photo", model: "realesrgan-x4plus", scale: 4 },
  { label: "2× Anime", model: "realesrgan-x4plus-anime", scale: 2 },
  { label: "4× Anime", model: "realesrgan-x4plus-anime", scale: 4 },
] as const;

interface EditorToolbarProps {
  isProcessing: boolean;
  onRemoveBackground: () => void;
  onSmartCrop: () => void;
  onAddColorBackground: () => void;
  onAddImage: () => void;
  onAiGenerate: () => void;
  onQuickAiEdit: () => void;
  onSaveLayerAsImage: () => void;
  onGenerateCarousel: () => void;
  onAddIcon: (dataUrl: string) => void;
  showIconPicker: boolean;
  onShowIconPickerChange: (open: boolean) => void;
  showLogoPicker: boolean;
  onShowLogoPickerChange: (open: boolean) => void;
  onUpscaleLayer: (scale: 2 | 4, model: string) => void;
}

export function EditorToolbar({
  isProcessing,
  onRemoveBackground,
  onSmartCrop,
  onAddColorBackground,
  onAddImage,
  onAiGenerate,
  onQuickAiEdit,
  onSaveLayerAsImage,
  onGenerateCarousel,
  onAddIcon,
  showIconPicker,
  onShowIconPickerChange,
  showLogoPicker,
  onShowLogoPickerChange,
  onUpscaleLayer,
}: EditorToolbarProps) {
  const editorStore = useEditorStoreApi();
  // Mount the lazy icon picker on first open, then keep it mounted so its
  // close animation still plays.
  const [iconPickerMounted, setIconPickerMounted] = useState(false);
  if (showIconPicker && !iconPickerMounted) {
    setIconPickerMounted(true);
  }
  const {
    activeTool,
    canUndo,
    canRedo,
    activeLayerIds,
    layers,
    canvasWidth,
    canvasHeight,
    setActiveTool,
    addTextLayer,
    addShapeLayer,
    updateLayer,
    undo,
    redo,
  } = useEditorStore();

  const activeLayer = layers.find((l) => activeLayerIds.includes(l.id));
  const isImage = activeLayer?.type === "image";
  const canEditImage = isImage && !isProcessing;
  const canPaintOnLayer =
    (isImage || activeLayer?.type === "draw") && !isProcessing;

  // Moves the layer just added (the active one) near the canvas centre
  const centreNewLayer = (halfHeight: number) => {
    const newLayerId = editorStore.getState().activeLayerIds[0];
    if (newLayerId) {
      updateLayer(newLayerId, {
        x: canvasWidth / 2 - 100,
        y: canvasHeight / 2 - halfHeight,
      });
    }
    setActiveTool("select");
  };

  const handleAddText = () => {
    addTextLayer("Your Text");
    centreNewLayer(24);
  };

  const handleAddShape = (
    shapeType: "rect" | "ellipse" | "polygon" | "star",
    options?: { sides?: number; starPoints?: number; innerRadiusRatio?: number }
  ) => {
    sounds.click();
    addShapeLayer(shapeType, options);
    centreNewLayer(75);
  };

  return (
    <div className="bs-island bs-island-panel scrollbar-none flex max-h-full w-12 shrink-0 flex-col items-center gap-1 self-start overflow-y-auto py-2">
      <ToolButton
        hint="Select (V)"
        icon={MousePointer}
        isActive={activeTool === "select"}
        label="Select Tool"
        onClick={() => setActiveTool("select")}
      />
      <GatedToolButton
        hint={canEditImage ? "Magic Select (W)" : "Select an image layer (W)"}
        icon={Lasso}
        isActive={activeTool === "magic-select"}
        isEnabled={canEditImage}
        label="Magic Select Tool"
        onClick={() => setActiveTool("magic-select")}
      />
      <ToolButton
        hint="Add Text (T)"
        icon={Type}
        label="Add Text"
        onClick={handleAddText}
      />
      <GatedTool hint="Add Shape" isEnabled>
        <DropDrawer>
          <DropDrawerTrigger
            aria-label="Add Shape"
            className={buttonVariants({
              size: "icon-sm",
              variant: "ghost",
            })}
          >
            <Shapes className="size-4" />
          </DropDrawerTrigger>
          <DropDrawerContent align="start" side="right">
            <DropDrawerItem onClick={() => handleAddShape("rect")}>
              Rectangle
            </DropDrawerItem>
            <DropDrawerItem onClick={() => handleAddShape("ellipse")}>
              Ellipse
            </DropDrawerItem>
            {POLYGON_SHAPES.map(({ label, sides }) => (
              <DropDrawerItem
                key={label}
                onClick={() => handleAddShape("polygon", { sides })}
              >
                {label}
              </DropDrawerItem>
            ))}
            <DropDrawerItem onClick={() => handleAddShape("star")}>
              Star
            </DropDrawerItem>
          </DropDrawerContent>
        </DropDrawer>
      </GatedTool>
      <ToolButton
        hint="Eyedropper (I)"
        icon={Pipette}
        isActive={activeTool === "eyedropper"}
        label="Eyedropper Tool"
        onClick={() => setActiveTool("eyedropper")}
      />
      <GatedToolButton
        hint={canPaintOnLayer ? "Brush (B)" : "Select an image layer (B)"}
        icon={Paintbrush}
        isActive={activeTool === "brush"}
        isEnabled={canPaintOnLayer}
        label="Brush Tool"
        onClick={() => setActiveTool("brush")}
      />
      <GatedToolButton
        hint={canPaintOnLayer ? "Eraser (E)" : "Select an image layer (E)"}
        icon={Eraser}
        isActive={activeTool === "eraser"}
        isEnabled={canPaintOnLayer}
        label="Eraser Tool"
        onClick={() => setActiveTool("eraser")}
      />
      <GatedToolButton
        hint={
          canEditImage ? "Crop Image (C)" : "Select an image layer to crop (C)"
        }
        icon={Crop}
        isActive={activeTool === "crop"}
        isEnabled={canEditImage}
        onClick={() => setActiveTool("crop")}
      />
      <GatedToolButton
        hint={
          canEditImage
            ? "Smart Crop: trim invisible borders (Q)"
            : "Select an image layer to smart crop (Q)"
        }
        icon={Scissors}
        isEnabled={canEditImage}
        onClick={onSmartCrop}
      />

      <div className="h-2 w-8 shrink-0" />

      <ToolButton hint="Add Image" icon={ImagePlus} onClick={onAddImage} />
      <ToolButton
        hint="Icon Picker (K)"
        icon={Smile}
        onClick={() => onShowIconPickerChange(true)}
      />
      <ToolButton
        hint="Logo Picker (L)"
        icon={Building2}
        onClick={() => onShowLogoPickerChange(true)}
      />
      <GatedToolButton
        hint={
          isImage
            ? "Save Layer as Image (Ctrl+Shift+S)"
            : "Select an image layer to save (Ctrl+Shift+S)"
        }
        icon={ImageDown}
        isEnabled={isImage}
        onClick={onSaveLayerAsImage}
        playSound={sounds.download}
      />

      {RELEASE_FEATURES.carouselGenerator && (
        <>
          <div className="h-2 w-8 shrink-0" />
          <ToolButton
            hint="Generate Carousel (G)"
            icon={Bot}
            onClick={onGenerateCarousel}
          />
        </>
      )}

      <GatedToolButton
        hint={
          isImage
            ? "Remove Background (X)"
            : "Select an image layer to remove background (X)"
        }
        icon={Wand2}
        isEnabled={canEditImage}
        onClick={onRemoveBackground}
      />
      <GatedToolButton
        hint={
          isImage
            ? "Add Color Background (P)"
            : "Select an image layer to add a color background (P)"
        }
        icon={PaintBucket}
        isEnabled={canEditImage}
        onClick={onAddColorBackground}
      />
      <GatedToolButton
        hint={
          isImage
            ? "Generate Image (A)"
            : "Select an image layer to generate (A)"
        }
        icon={Sparkles}
        isEnabled={!isProcessing}
        onClick={onAiGenerate}
      />
      <GatedToolButton
        hint={
          isImage
            ? "Quick AI Edit (Z)"
            : "Select an image layer to quick edit (Z)"
        }
        icon={Zap}
        isEnabled={canEditImage}
        onClick={onQuickAiEdit}
      />
      <GatedTool
        hint={
          isImage ? "Upscale Layer (AI)" : "Select an image layer to upscale"
        }
        isEnabled={canEditImage}
      >
        <DropDrawer>
          <DropDrawerTrigger
            aria-label="Upscale Layer"
            className={buttonVariants({
              size: "icon-sm",
              variant: "ghost",
            })}
            disabled={!canEditImage}
          >
            <Maximize2 className="size-4" />
          </DropDrawerTrigger>
          <DropDrawerContent align="start" side="right">
            {UPSCALE_CHOICES.map(({ label, model, scale }) => (
              <DropDrawerItem
                key={label}
                onClick={() => {
                  sounds.click();
                  onUpscaleLayer(scale, model);
                }}
              >
                {label}
              </DropDrawerItem>
            ))}
          </DropDrawerContent>
        </DropDrawer>
      </GatedTool>

      <div className="h-2 w-8 shrink-0" />

      <GatedToolButton
        hint="Undo (Ctrl+Z)"
        icon={Undo2}
        isEnabled={canUndo()}
        keepsHint
        onClick={undo}
      />
      <GatedToolButton
        hint="Redo (Ctrl+Y)"
        icon={Redo2}
        isEnabled={canRedo()}
        keepsHint
        onClick={redo}
      />

      {iconPickerMounted && (
        <Suspense fallback={null}>
          <IconPicker
            onOpenChange={onShowIconPickerChange}
            onSelect={onAddIcon}
            open={showIconPicker}
          />
        </Suspense>
      )}
      <LogoPicker onOpenChange={onShowLogoPickerChange} open={showLogoPicker} />
    </div>
  );
}
