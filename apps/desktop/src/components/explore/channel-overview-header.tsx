import { Tv2 } from "lucide-react";
import { ExperimentalPill } from "@/components/shared/experimental-pill";
import { formatCount } from "@/lib/youtube-api";
import type { MyChannelOverview } from "@/lib/youtube-my-channel-api";

/** The top of the My Channel page: avatar, name, handle and totals. */
export function ChannelOverviewHeader({
  channel,
}: {
  channel: MyChannelOverview;
}) {
  const stats = [
    {
      label: "Subscribers",
      value:
        channel.subscriberCount === null
          ? "Hidden"
          : formatCount(channel.subscriberCount),
    },
    { label: "Views", value: formatCount(channel.viewCount) },
    { label: "Videos", value: formatCount(channel.videoCount) },
  ];

  return (
    // On a narrow window the totals wrap under the name instead of squeezing it.
    <div className="mb-5 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-border bg-muted/30 p-4">
      {channel.avatarUrl ? (
        // biome-ignore lint/performance/noImgElement: a remote YouTube avatar, in a Vite app with no image optimiser.
        <img
          alt=""
          className="size-14 shrink-0 rounded-full object-cover"
          height={56}
          referrerPolicy="no-referrer"
          src={channel.avatarUrl}
          width={56}
        />
      ) : (
        <div className="flex size-14 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Tv2 className="size-6" />
        </div>
      )}
      <div className="flex min-w-0 flex-[1_1_10rem] flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <p className="truncate font-semibold text-base" title={channel.title}>
            {channel.title}
          </p>
          <ExperimentalPill page="my-channel" />
        </div>
        {channel.handle && (
          <p className="truncate text-muted-foreground text-xs">
            {channel.handle}
          </p>
        )}
      </div>
      <dl className="ml-auto flex shrink-0 items-center gap-6">
        {stats.map((stat) => (
          <div className="flex flex-col items-end gap-0.5" key={stat.label}>
            <dt className="text-muted-foreground text-xs">{stat.label}</dt>
            <dd className="font-semibold text-sm tabular-nums">{stat.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
