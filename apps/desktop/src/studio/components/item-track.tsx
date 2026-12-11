import { memo } from "react";
import { TrackItemBlock } from "@/studio/components/track-item-block";
import { useVideoEditor } from "@/studio/stores/video-editor-store";

interface ItemTrackProps {
  trackId: string;
  label: string;
  /** Height of the lane (CSS px). */
  height: number;
  pxPerSecond: number;
}

/** One overlay or audio track: its titles or other items, on output time. */
const ItemTrackView = ({
  trackId,
  label,
  height,
  pxPerSecond,
}: ItemTrackProps) => {
  const track = useVideoEditor((state) =>
    state.edit.tracks?.find((candidate) => candidate.id === trackId)
  );
  const selection = useVideoEditor((state) => state.selection);
  if (!track) {
    return null;
  }
  return (
    <ul
      aria-label={label}
      className={`relative w-full ${track.locked ? "bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgba(127,127,127,0.07)_6px_12px)]" : ""}`}
      data-track="items"
      style={{ height }}
    >
      {track.items.map((item) => (
        <li className="contents" key={item.id}>
          <TrackItemBlock
            dimmed={track.hidden === true || track.muted === true}
            item={item}
            locked={track.locked === true}
            pxPerSecond={pxPerSecond}
            selected={selection?.kind === "item" && selection.id === item.id}
            trackId={track.id}
            trackKind={track.kind}
          />
        </li>
      ))}
    </ul>
  );
};

export const ItemTrack = memo(ItemTrackView);
