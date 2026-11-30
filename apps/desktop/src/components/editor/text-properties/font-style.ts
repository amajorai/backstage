import type { TextLayer } from "@/stores/use-editor-store";

type FontStyle = TextLayer["fontStyle"];
type TextDecoration = NonNullable<TextLayer["textDecoration"]>;

/** The four style buttons of the text panel. */
export type TextStyleFlag = "bold" | "italic" | "underline" | "line-through";

/** The font style with bold or italic switched, the other kept. */
export function toggleFontStyle(
  style: FontStyle,
  flag: "bold" | "italic"
): FontStyle {
  const bold = style.includes("bold") !== (flag === "bold");
  const italic = style.includes("italic") !== (flag === "italic");
  if (bold && italic) {
    return "bold italic";
  }
  if (bold) {
    return "bold";
  }
  return italic ? "italic" : "normal";
}

/** The decoration with underline or strike-through switched, the other kept. */
export function toggleDecoration(
  decoration: TextLayer["textDecoration"],
  line: "underline" | "line-through"
): TextDecoration {
  const current = decoration ?? "";
  const underline = current.includes("underline") !== (line === "underline");
  const strike = current.includes("line-through") !== (line === "line-through");
  if (underline && strike) {
    return "underline line-through";
  }
  if (underline) {
    return "underline";
  }
  return strike ? "line-through" : "";
}

/** True when the style button for `flag` shows as on. */
export function hasTextStyle(layer: TextLayer, flag: TextStyleFlag): boolean {
  if (flag === "bold" || flag === "italic") {
    return layer.fontStyle.includes(flag);
  }
  return (layer.textDecoration ?? "").includes(flag);
}

/** The layer update for a click on the style button for `flag`. */
export function toggleTextStyle(
  layer: TextLayer,
  flag: TextStyleFlag
): Pick<TextLayer, "fontStyle"> | Pick<TextLayer, "textDecoration"> {
  if (flag === "bold" || flag === "italic") {
    return { fontStyle: toggleFontStyle(layer.fontStyle, flag) };
  }
  return { textDecoration: toggleDecoration(layer.textDecoration, flag) };
}
