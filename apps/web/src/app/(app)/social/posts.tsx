"use client";

import { useTabSlide } from "@repo/ui/hooks/use-tab-slide";
import type { Route } from "next";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useState } from "react";
import { Skeleton } from "@/components/skeleton";
import { errorWords } from "@/lib/social/api";
import {
  FILTERS,
  type Filter,
  isWaiting,
  matchesFilter,
} from "@/lib/social/status";
import { addDays, dayKey } from "@/lib/social/time";
import type { SocialPost } from "@/lib/social/types";
import {
  type Layout,
  PLAIN_VIEW,
  savedView,
  type View,
  viewFrom,
  viewQuery,
} from "@/lib/social/view";
import { click as playClick } from "@/lib/sounds";
import { Calendar } from "./calendar";
import { PostCard } from "./post-card";
import { PostsSample } from "./posts-sample";
import { Reload } from "./reload";
import { usePosts } from "./use-posts";
import "./posts-slide.css";

const FILTER_NAMES: Record<Filter, string> = {
  all: "All",
  failed: "Needs you",
  posted: "Posted",
  scheduled: "Scheduled",
};
const LAYOUTS: { id: Layout; name: string }[] = [
  { id: "list", name: "List" },
  { id: "calendar", name: "Calendar" },
];
const LAYOUT_IDS = LAYOUTS.map(({ id }) => id);
const NOTHING: Record<Filter, string> = {
  all: "Nothing here yet.",
  failed: "Nothing needs you.",
  posted: "Nothing posted yet.",
  scheduled: "Nothing scheduled.",
};
const A_YEAR = 365;

/**
 * How the page is set. The address says it, so Back, Forward and a shared
 * link work. A plain address gets what this person chose last time. The view
 * is kept here too, because the address follows a moment after a tap.
 */
function useView() {
  const query = useSearchParams();
  const [view, setView] = useState(
    () => viewFrom(new URLSearchParams(query)) ?? PLAIN_VIEW
  );
  const day = query.get("day");

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new address is the reason to look
  useLayoutEffect(() => {
    // The address itself is never behind a second quick tap.
    const now = new URLSearchParams(window.location.search);
    setView(viewFrom(now) ?? PLAIN_VIEW);
  }, [query]);

  const show = (next: View, nextDay: string | null) => {
    window.history.replaceState(null, "", viewQuery(next, nextDay));
  };

  useEffect(() => {
    if (viewFrom(new URLSearchParams(window.location.search)) === null) {
      window.history.replaceState(null, "", viewQuery(savedView.read(), null));
    }
  }, []);

  return {
    change: (part: Partial<View>) => {
      const next = { ...view, ...part };
      setView(next);
      savedView.write(next);
      show(next, day);
    },
    chooseDay: (next: Date) => show(view, dayKey(next)),
    day,
    view,
  };
}

function PostList({
  onChanged,
  posts,
  title,
}: {
  onChanged: (id: string) => Promise<void>;
  posts: SocialPost[];
  title: string;
}) {
  if (posts.length === 0) {
    return null;
  }
  return (
    <section className="so-part">
      <h2 className="bh-display bh-h3">{title}</h2>
      <ul className="so-posts">
        {posts.map((post) => (
          <PostCard key={post.id} onChanged={onChanged} post={post} />
        ))}
      </ul>
    </section>
  );
}

function Empty({ filter, linked }: { filter: Filter; linked: boolean }) {
  return (
    <section className="ac-card">
      <h2 className="bh-display bh-h3">{NOTHING[filter]}</h2>
      {linked || filter !== "all" ? (
        <p className="ac-card-body">
          Write a post or pick a video Backstage exported, and choose when it
          goes out.
        </p>
      ) : (
        <p className="ac-card-body">
          Link the account you want to post to. Then write your first post.
        </p>
      )}
      <div className="bh-cta-row">
        <Link
          className="bh-btn"
          data-look="ink"
          href={(linked ? "/social/new" : "/social/accounts") as Route}
        >
          {linked ? "Write a post" : "Link an account"}
        </Link>
      </div>
    </section>
  );
}

/** Reads one more year of posts each time. */
function Older({
  loadBack,
  since,
}: {
  loadBack: (from: Date) => Promise<number>;
  since: Date;
}) {
  const [state, setState] = useState<"all" | "loading" | "more">("more");
  const [problem, setProblem] = useState("");

  async function show() {
    playClick();
    setState("loading");
    setProblem("");
    try {
      const found = await loadBack(addDays(since, -A_YEAR));
      setState(found > 0 ? "more" : "all");
    } catch (error) {
      setState("more");
      setProblem(errorWords(error));
    }
  }

  return (
    <div className="so-older">
      {state === "all" ? (
        <p>There are no older posts.</p>
      ) : (
        <button
          className="bh-btn"
          data-size="sm"
          disabled={state === "loading"}
          onClick={show}
          type="button"
        >
          {state === "loading" ? "Looking..." : "Show older posts"}
        </button>
      )}
      {problem ? <p role="alert">{problem}</p> : null}
    </div>
  );
}

/** The posts of one filter. On a phone two of these can be in view. */
function FilteredPosts({
  filter,
  linked,
  onChanged,
  posts,
}: {
  filter: Filter;
  linked: boolean;
  onChanged: (id: string) => Promise<void>;
  posts: SocialPost[];
}) {
  const shown = posts.filter((post) => matchesFilter(post, filter));
  const coming = shown.filter(isWaiting);
  const past = shown.filter((post) => !isWaiting(post)).reverse();
  return (
    <div className="so-view" data-pane={filter}>
      {shown.length === 0 ? <Empty filter={filter} linked={linked} /> : null}
      <PostList onChanged={onChanged} posts={coming} title="Coming up" />
      <PostList onChanged={onChanged} posts={past} title="History" />
    </div>
  );
}

export function Posts({ linked }: { linked: boolean }) {
  const { change, chooseDay, day, view } = useView();
  const { loadAll, loadBack, posts, problem, reload, since } = usePosts();
  const filters = useTabSlide({
    onTab: (filter: Filter) => {
      playClick();
      change({ filter });
    },
    tab: view.filter,
    tabs: FILTERS,
  });
  // A finger on the list goes to the next filter, and one on the calendar to
  // the next month. So only a tap slides from one to the other.
  const layouts = useTabSlide({
    drag: false,
    onTab: (layout: Layout) => {
      playClick();
      change({ layout });
    },
    tab: view.layout,
    tabs: LAYOUT_IDS,
  });
  const waitsForYou =
    posts?.filter((post) => matchesFilter(post, "failed")).length ?? 0;

  return (
    <div className="bh-wrap so-room">
      <div className="so-bar">
        <fieldset className="so-choice">
          <legend className="sr-only">Which posts</legend>
          <span aria-hidden="true" className="so-mark" ref={filters.mark} />
          {FILTERS.map((filter) => (
            <button
              aria-pressed={view.filter === filter}
              data-tab={filter}
              key={filter}
              onClick={() => filters.to(filter)}
              type="button"
            >
              <span className="so-word">{FILTER_NAMES[filter]}</span>
              {filter === "failed" && waitsForYou > 0 ? (
                <span className="so-count">{waitsForYou}</span>
              ) : null}
            </button>
          ))}
        </fieldset>
        <fieldset className="so-choice">
          <legend className="sr-only">Show as</legend>
          <span aria-hidden="true" className="so-mark" ref={layouts.mark} />
          {LAYOUTS.map((layout) => (
            <button
              aria-pressed={view.layout === layout.id}
              data-tab={layout.id}
              key={layout.id}
              onClick={() => layouts.to(layout.id)}
              type="button"
            >
              <span className="so-word">{layout.name}</span>
            </button>
          ))}
        </fieldset>
        <Reload onReload={loadAll} />
      </div>
      {problem ? (
        <div className="so-note" data-kind="bad" role="alert">
          <p>{problem}</p>
          <button
            className="bh-btn"
            data-size="sm"
            onClick={() => {
              playClick();
              loadAll();
            }}
            type="button"
          >
            Try again
          </button>
        </div>
      ) : null}
      {posts === null && !problem ? (
        <Skeleton label="Loading your posts" loading>
          <PostsSample />
        </Skeleton>
      ) : null}
      {posts ? (
        <div className="so-frame" ref={layouts.frame}>
          <div>
            {layouts.panes.map((layout) =>
              layout === "calendar" ? (
                <div className="so-view" data-pane={layout} key={layout}>
                  <Calendar
                    day={day}
                    loadBack={loadBack}
                    onChanged={reload}
                    onChoose={chooseDay}
                    posts={posts.filter((post) =>
                      matchesFilter(post, view.filter)
                    )}
                  />
                </div>
              ) : (
                <div className="so-view" data-pane={layout} key={layout}>
                  <div className="so-frame" ref={filters.frame}>
                    <div>
                      {filters.panes.map((filter) => (
                        <FilteredPosts
                          filter={filter}
                          key={filter}
                          linked={linked}
                          onChanged={reload}
                          posts={posts}
                        />
                      ))}
                    </div>
                  </div>
                  {since ? <Older loadBack={loadBack} since={since} /> : null}
                </div>
              )
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
