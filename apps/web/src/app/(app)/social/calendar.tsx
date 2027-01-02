"use client";

import { useSwipe } from "@repo/ui/hooks/use-touch";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { errorWords } from "@/lib/social/api";
import { postStatus, STATUS_WORDS } from "@/lib/social/status";
import {
  addDays,
  addMonths,
  dayKey,
  formatDay,
  formatMonth,
  formatTime,
  monthDays,
  readDay,
} from "@/lib/social/time";
import type { SocialPost } from "@/lib/social/types";
import { click as playClick } from "@/lib/sounds";
import { PostCard } from "./post-card";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SHOWN_IN_DAY = 3;
const STEPS: Record<string, number> = {
  ArrowDown: 7,
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
};

function byDay(posts: SocialPost[]): Map<string, SocialPost[]> {
  const days = new Map<string, SocialPost[]>();
  for (const post of posts) {
    const key = dayKey(new Date(post.dueAt));
    days.set(key, [...(days.get(key) ?? []), post]);
  }
  return days;
}

function dayWords(day: Date, posts: SocialPost[]): string {
  const states = posts.map((post) => STATUS_WORDS[postStatus(post)]);
  return [formatDay(day), ...states].join(", ");
}

/** What a day of the calendar holds: times on a wide page, dots on a phone. */
function DayPosts({ posts }: { posts: SocialPost[] }) {
  return (
    <span aria-hidden="true" className="so-day-posts">
      {posts.slice(0, SHOWN_IN_DAY).map((post) => (
        <span data-state={postStatus(post)} key={post.id}>
          <b>{formatTime(new Date(post.dueAt))}</b> {post.text}
        </span>
      ))}
      {posts.length > SHOWN_IN_DAY ? (
        <small>+{posts.length - SHOWN_IN_DAY}</small>
      ) : null}
    </span>
  );
}

/** A month of posts, and under it the posts of the chosen day. */
export function Calendar({
  day,
  loadBack,
  onChanged,
  onChoose,
  posts,
}: {
  /** The chosen day in the address. Today when it names none. */
  day: string | null;
  loadBack: (from: Date) => Promise<number>;
  onChanged: (id: string) => Promise<void>;
  onChoose: (day: Date) => void;
  posts: SocialPost[];
}) {
  const now = new Date();
  const today = dayKey(now);
  const chosen = readDay(day, now) ?? addDays(now, 0);
  const chosenKey = dayKey(chosen);
  const [problem, setProblem] = useState("");
  const grid = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(false);
  const cells = monthDays(chosen);
  const firstShown = cells[0].getTime();
  const days = byDay(posts);
  const ofDay = days.get(chosenKey) ?? [];

  // Months before the posts that are loaded bring theirs with them.
  useEffect(() => {
    let current = true;
    loadBack(new Date(firstShown))
      .then(() => current && setProblem(""))
      .catch((error) => current && setProblem(errorWords(error)));
    return () => {
      current = false;
    };
  }, [firstShown, loadBack]);

  // The arrow keys take the focus along, also into another month.
  useEffect(() => {
    if (moveFocus.current) {
      moveFocus.current = false;
      grid.current
        ?.querySelector<HTMLElement>(`[data-day="${chosenKey}"]`)
        ?.focus();
    }
  }, [chosenKey]);

  function onKeyDown(event: KeyboardEvent) {
    const step = STEPS[event.key];
    if (step) {
      event.preventDefault();
      moveFocus.current = true;
      onChoose(addDays(chosen, step));
    }
  }

  function turn(months: number) {
    playClick();
    const first = addMonths(chosen, months);
    const thisMonth = dayKey(first).slice(0, 7) === today.slice(0, 7);
    onChoose(thisMonth ? now : first);
  }
  const swipe = useSwipe(turn);

  return (
    <>
      <section aria-label="Calendar" className="so-calendar">
        <div className="so-month">
          <h2 aria-live="polite" className="bh-display bh-h3">
            {formatMonth(chosen)}
          </h2>
          <button
            className="bh-btn"
            data-size="sm"
            onClick={() => {
              playClick();
              onChoose(now);
            }}
            type="button"
          >
            Today
          </button>
          <button
            aria-label="Month before"
            className="bh-btn so-turn"
            onClick={() => turn(-1)}
            type="button"
          >
            <ChevronLeft aria-hidden="true" size={18} />
          </button>
          <button
            aria-label="Month after"
            className="bh-btn so-turn"
            onClick={() => turn(1)}
            type="button"
          >
            <ChevronRight aria-hidden="true" size={18} />
          </button>
        </div>
        {problem ? <p role="alert">{problem}</p> : null}
        <div aria-hidden="true" className="so-week">
          {WEEKDAYS.map((name) => (
            <span key={name}>{name}</span>
          ))}
        </div>
        <div className="so-days" ref={grid} {...swipe}>
          {cells.map((cell) => {
            const key = dayKey(cell);
            const here = days.get(key) ?? [];
            return (
              <button
                aria-current={key === today ? "date" : undefined}
                aria-label={dayWords(cell, here)}
                aria-pressed={key === chosenKey}
                data-day={key}
                data-other={
                  cell.getMonth() === chosen.getMonth() ? undefined : ""
                }
                key={key}
                onClick={() => {
                  playClick();
                  onChoose(cell);
                }}
                onKeyDown={onKeyDown}
                tabIndex={key === chosenKey ? 0 : -1}
                type="button"
              >
                <span aria-hidden="true" className="so-day-number">
                  {cell.getDate()}
                </span>
                <DayPosts posts={here} />
              </button>
            );
          })}
        </div>
      </section>
      <section className="so-part">
        <h2 className="bh-display bh-h3">{formatDay(chosen)}</h2>
        {ofDay.length === 0 ? (
          <p className="so-quiet">No posts on this day.</p>
        ) : (
          <ul className="so-posts">
            {ofDay.map((post) => (
              <PostCard key={post.id} onChanged={onChanged} post={post} />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
