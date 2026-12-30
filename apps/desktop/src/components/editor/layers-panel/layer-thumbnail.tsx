// The small picture in front of a layer name.
import { Folder, FolderOpen } from "lucide-react";
import type { Layer } from "@/stores/use-editor-store";

export function LayerThumbnail({ layer }: { layer: Layer }) {
  if (layer.type === "group") {
    return layer.collapsed ? (
      <Folder className="size-4 shrink-0 text-muted-foreground" />
    ) : (
      <FolderOpen className="size-4 shrink-0 text-muted-foreground" />
    );
  }
  if (layer.type === "image" || layer.type === "draw") {
    return (
      <img
        alt=""
        className="size-7 shrink-0 rounded-sm object-cover"
        src={layer.dataUrl}
        style={{
          background:
            "repeating-conic-gradient(#808080 0% 25%, transparent 0% 50%) 0 0 / 6px 6px",
        }}
      />
    );
  }
  if (layer.type === "animated-image") {
    return (
      <img
        alt=""
        className="size-7 shrink-0 rounded-sm object-cover"
        src={layer.frames[0]}
      />
    );
  }
  if (layer.type === "text") {
    return (
      <div
        className="flex size-7 shrink-0 items-center justify-center rounded-sm font-bold text-[11px]"
        style={{ color: layer.fill, background: `${layer.fill}22` }}
      >
        T
      </div>
    );
  }
  if (layer.type === "shape") {
    return (
      <div
        className="size-7 shrink-0 rounded-sm border border-white/10"
        style={{ background: layer.fill || "#888" }}
      />
    );
  }
  if (layer.type === "svg") {
    const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(layer.svgString)}`;
    return (
      <img
        alt=""
        className="size-7 shrink-0 rounded-sm object-cover"
        src={encoded}
      />
    );
  }
  return <div className="size-7 shrink-0 rounded-sm bg-muted" />;
}
