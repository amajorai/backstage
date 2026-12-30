import { type KeyboardEvent, useEffect, useRef } from "react";
import type { StageView } from "@/components/editor/konva-canvas/stage-view";
import { DEFAULT_TEXT_WIDTH } from "@/lib/layer-geometry";
import { isComposing } from "@/lib/shortcut-match";
import { useEditorStoreApi } from "@/stores/editor-store-context";
import type { TextLayer } from "@/stores/use-editor-store";

/** As high as its text. */
function fitHeight(box: HTMLTextAreaElement) {
  box.style.height = "auto";
  box.style.height = `${box.scrollHeight}px`;
}

/** The look of the layer itself, so the text stays in place while editing. */
function boxStyle(layer: TextLayer, view: StageView): React.CSSProperties {
  const { offsetX, offsetY, scale } = view;
  const lineHeight = layer.lineHeight ?? 1;
  return {
    color: layer.fill,
    fontFamily: layer.fontFamily,
    fontSize: layer.fontSize * scale,
    fontStyle: layer.fontStyle.includes("italic") ? "italic" : "normal",
    fontWeight: layer.fontStyle.includes("bold") ? "bold" : "normal",
    left: offsetX + layer.x * scale,
    letterSpacing: `${(layer.letterSpacing ?? 0) * scale}px`,
    lineHeight,
    minHeight: layer.fontSize * lineHeight * scale,
    overflow: "hidden",
    overflowWrap: "break-word",
    textAlign: layer.align ?? "left",
    textTransform: layer.textTransform ?? "none",
    top: offsetY + layer.y * scale,
    transform: `rotate(${layer.rotation}deg)`,
    transformOrigin: "top left",
    whiteSpace: "pre-wrap",
    width: (layer.width ?? DEFAULT_TEXT_WIDTH) * scale,
  };
}

/** Edits a text layer in place, after a double click. */
export function TextEditBox({
  layer,
  onDone,
  view,
}: {
  layer: TextLayer;
  onDone: () => void;
  view: StageView;
}) {
  const store = useEditorStoreApi();
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const textBefore = useRef(layer.text);
  const isDone = useRef(false);

  useEffect(() => {
    const box = boxRef.current;
    if (box) {
      fitHeight(box);
      box.focus();
      box.select();
    }
  }, []);

  const finish = () => {
    // Closing the box takes the focus away from it, which ends here again
    if (isDone.current) {
      return;
    }
    isDone.current = true;
    const { text } = layer;
    if (text !== textBefore.current) {
      // One undo step that goes back to the text from before
      const { pushHistory, updateLayer } = store.getState();
      updateLayer(layer.id, { text: textBefore.current });
      pushHistory("Edit Text");
      updateLayer(layer.id, { text });
    }
    onDone();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (isComposing(e)) {
      return;
    }
    if (e.key === "Escape" || (e.key === "Enter" && e.shiftKey)) {
      e.preventDefault();
      finish();
    }
  };

  return (
    <textarea
      aria-label="Text"
      className="absolute m-0 resize-none border-none bg-transparent p-0 outline-1 focus:outline-blue-500"
      onBlur={finish}
      onChange={(e) => {
        store.getState().updateLayer(layer.id, { text: e.target.value });
        fitHeight(e.target);
      }}
      onKeyDown={onKeyDown}
      ref={boxRef}
      style={boxStyle(layer, view)}
      value={layer.text}
    />
  );
}
