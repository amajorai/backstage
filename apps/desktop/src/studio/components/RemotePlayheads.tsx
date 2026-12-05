import { memo } from "react";
import { useCollabPeople } from "@/studio/components/collab-peers";
import {
  msToPx,
  TIMELINE_START_PX,
} from "@/studio/components/timeline-geometry";

interface RemotePlayheadsProps {
  pxPerSecond: number;
}

/**
 * The playheads of the other people in a collaboration session: a thin line
 * in each person's colour with their name at the top. Below this user's own
 * playhead. Renders nothing without a session.
 */
export const RemotePlayheads = memo(({ pxPerSecond }: RemotePlayheadsProps) => {
  const people = useCollabPeople();
  return (
    <>
      {people.map((person) =>
        person.isSelf || person.playheadMs === null ? null : (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 left-0 z-[15] w-px opacity-90"
            data-peer={person.peerId}
            key={person.peerId}
            style={{
              backgroundColor: person.color,
              transform: `translate3d(${
                TIMELINE_START_PX + msToPx(person.playheadMs, pxPerSecond)
              }px, 0, 0)`,
            }}
          >
            <span
              className="absolute top-0.5 left-1 max-w-32 truncate whitespace-nowrap rounded px-1 py-px font-medium text-[11px] leading-4 shadow-sm"
              style={{ backgroundColor: person.color, color: person.textColor }}
            >
              {person.name}
            </span>
          </div>
        )
      )}
    </>
  );
});
RemotePlayheads.displayName = "RemotePlayheads";
