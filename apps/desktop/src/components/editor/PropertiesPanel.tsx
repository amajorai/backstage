import { Slider } from "@repo/ui/slider";
import { useEffect, useRef, useState } from "react";
import { sileo } from "sileo";
import { AdjustmentProperties } from "@/components/editor/adjustment-properties";
import { ImageProperties } from "@/components/editor/image-properties";
import { PositionProperties } from "@/components/editor/position-properties";
import { ShadowProperties } from "@/components/editor/shadow-properties";
import { ShapeProperties } from "@/components/editor/shape-properties";
import { SvgProperties } from "@/components/editor/svg-properties";
import { TextProperties } from "@/components/editor/text-properties";
import { useEditorStore } from "@/stores/editor-store-context";
import { DEFAULT_ADJUSTMENTS, type Layer } from "@/stores/use-editor-store";

const FALLBACK_FONTS = [
  "Inter",
  "Arial",
  "Helvetica",
  "Times New Roman",
  "Georgia",
  "Verdana",
  "Courier New",
  "Impact",
  "Comic Sans MS",
];

async function getSystemFonts(): Promise<string[]> {
  try {
    if ("queryLocalFonts" in window) {
      const fonts = await (
        window as unknown as {
          queryLocalFonts: () => Promise<
            { fullName: string; family: string }[]
          >;
        }
      ).queryLocalFonts();
      // Use the CSS `family` name (e.g. "Arial"), not `fullName` (e.g.
      // "Arial Bold"). Only the family name is valid for font-family /
      // canvas ctx.font; fullName silently falls back to a default font.
      // Weight/style are applied separately via the Bold/Italic toggles.
      const fontNames = [...new Set(fonts.map((f) => f.family))].sort();
      return fontNames.length > 0 ? fontNames : FALLBACK_FONTS;
    }
  } catch (error) {
    console.warn("Could not query local fonts:", error);
  }
  return FALLBACK_FONTS;
}

/** Types whose panel can edit several layers at once (svg colour maps are per file). */
const MULTI_EDITABLE_TYPES = new Set<Layer["type"]>([
  "text",
  "shape",
  "image",
  "draw",
  "animated-image",
]);

/** A pause longer than this starts a new undo step for the same property. */
const EDIT_COALESCE_MS = 500;

export function PropertiesPanel() {
  const { layers, activeLayerIds, updateLayer, updateLayersMap, pushHistory } =
    useEditorStore();
  const activeLayer =
    activeLayerIds.length === 1
      ? layers.find((l) => l.id === activeLayerIds[0])
      : null;
  const isMultiple = activeLayerIds.length > 1;
  const selectedLayers = layers.filter((l) => activeLayerIds.includes(l.id));
  // Multi-select: the type panel is shown when every selected layer has the
  // same type; the first selected layer supplies the shown values and every
  // change goes to all of them (Canva behaviour)
  const sharedType =
    selectedLayers.length > 0 &&
    selectedLayers.every((l) => l.type === selectedLayers[0].type)
      ? selectedLayers[0].type
      : null;
  const panelLayer =
    activeLayer ??
    (isMultiple && sharedType && MULTI_EDITABLE_TYPES.has(sharedType)
      ? selectedLayers[0]
      : null);

  const [fontFamilies, setFontFamilies] = useState<string[]>(FALLBACK_FONTS);
  // Last property edit: which layers + which properties, and when (B43)
  const lastEditRef = useRef<{ key: string; at: number }>({ key: "", at: 0 });

  useEffect(() => {
    getSystemFonts().then(setFontFamilies);
  }, []);

  // One undo step per gesture on one property: a new step starts when the
  // edited layers or properties change, or after a 500 ms pause since the
  // LAST change (not since the last push), so a long slider drag is one step
  // and two different properties are never merged (B43)
  const pushHistoryCoalesced = (fields: string) => {
    const now = Date.now();
    const key = `${activeLayerIds.join(",")}|${fields}`;
    const last = lastEditRef.current;
    if (key !== last.key || now - last.at > EDIT_COALESCE_MS) {
      pushHistory("Edit Properties");
    }
    lastEditRef.current = { key, at: now };
  };

  const updateWithHistory = (updates: Partial<Layer>) => {
    pushHistoryCoalesced(
      Object.keys(updates)
        .sort((a, b) => a.localeCompare(b))
        .join(",")
    );
    if (isMultiple) {
      const perLayer: Record<string, Partial<Layer>> = {};
      for (const id of activeLayerIds) {
        perLayer[id] = updates;
      }
      updateLayersMap(perLayer);
    } else if (activeLayer) {
      updateLayer(activeLayer.id, updates);
    }
  };

  // Position panel: each layer gets its own x/y/scale, one step per field
  const applyPerLayer = (
    updates: Record<string, Partial<Layer>>,
    field: string
  ) => {
    if (Object.keys(updates).length === 0) return;
    pushHistoryCoalesced(`position:${field}`);
    updateLayersMap(updates);
  };

  if (!(activeLayer || isMultiple)) {
    return (
      <div className="flex h-full w-full items-center justify-center border-border border-l bg-background p-4">
        <p className="text-center text-muted-foreground text-sm">
          Select a layer to edit properties
        </p>
      </div>
    );
  }

  const handleRefreshFonts = async () => {
    sileo.show({ title: "Refreshing fonts..." });
    try {
      const fonts = await getSystemFonts();
      console.log("Loaded fonts:", fonts);
      setFontFamilies(fonts);
      sileo.success({
        title: `Found ${fonts.length} fonts. Check console for list.`,
      });
    } catch (e) {
      sileo.error({ title: "Failed to load fonts" });
    }
  };

  const shownOpacity = (activeLayer ?? selectedLayers[0])?.opacity ?? 1;

  return (
    <div className="h-full w-full shrink-0 overflow-y-auto border-border border-l bg-background">
      <div className="px-4 py-3">
        <span className="font-semibold text-muted-foreground text-xs uppercase">
          Properties
        </span>
      </div>
      <div className="space-y-4 p-4">
        {/* Its own key space: the type panels below are keyed by the layer
            id, and two equal keys made React keep stale Position blocks */}
        <PositionProperties
          activeLayerIds={activeLayerIds}
          key={`position:${activeLayerIds.join(",")}`}
          layers={layers}
          onApply={applyPerLayer}
        />

        {/* Common: Opacity */}
        <div className="border-border border-t pt-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-muted-foreground text-xs">Opacity</span>
            <span className="text-muted-foreground text-xs">
              {Math.round(shownOpacity * 100)}%
            </span>
          </div>
          <Slider
            aria-label="Opacity"
            max={1}
            min={0}
            onValueChange={(value) => updateWithHistory({ opacity: value[0] })}
            step={0.01}
            value={[shownOpacity]}
          />
          {isMultiple && (
            <p className="mt-2 text-center text-muted-foreground text-xs">
              {activeLayerIds.length} items selected
              {panelLayer ? "" : ": mixed types, shared settings only"}
            </p>
          )}
        </div>

        {/* Text-specific properties */}
        {panelLayer?.type === "text" && (
          <>
            <TextProperties
              fontFamilies={fontFamilies}
              key={panelLayer.id}
              layer={panelLayer}
              multi={isMultiple}
              onRefreshFonts={handleRefreshFonts}
              onUpdate={updateWithHistory}
            />
            <ShadowProperties layer={panelLayer} onUpdate={updateWithHistory} />
          </>
        )}

        {/* Shape-specific properties */}
        {panelLayer?.type === "shape" && (
          <ShapeProperties
            key={panelLayer.id}
            layer={panelLayer}
            onUpdate={updateWithHistory}
          />
        )}

        {/* Image-specific */}
        {panelLayer?.type === "image" && (
          <ImageProperties
            key={panelLayer.id}
            layer={panelLayer}
            multi={isMultiple}
            onUpdate={updateWithHistory}
          />
        )}

        {/* SVG-specific (single only: colour maps belong to one file) */}
        {panelLayer?.type === "svg" && (
          <SvgProperties
            layer={panelLayer}
            onUpdate={(updates) => updateWithHistory(updates as Partial<Layer>)}
          />
        )}

        {/* Draw-specific */}
        {panelLayer?.type === "draw" && (
          <AdjustmentProperties
            adjustments={panelLayer.adjustments ?? { ...DEFAULT_ADJUSTMENTS }}
            onUpdate={(adjustments) => updateWithHistory({ adjustments })}
          />
        )}

        {/* Animated image-specific */}
        {panelLayer?.type === "animated-image" && (
          <AdjustmentProperties
            adjustments={panelLayer.adjustments ?? { ...DEFAULT_ADJUSTMENTS }}
            onUpdate={(adjustments) => updateWithHistory({ adjustments })}
          />
        )}
      </div>
    </div>
  );
}
