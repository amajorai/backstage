"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorWords, fetchPost, fetchPosts } from "@/lib/social/api";
import { isMoving, mergePosts } from "@/lib/social/status";
import { addDays } from "@/lib/social/time";
import type { SocialPost } from "@/lib/social/types";

const DAYS_BACK = 90;
/** Posts can be scheduled for a year ahead, so that is all there is. */
const DAYS_AHEAD = 367;
const LOOK_AGAIN = 5000;
const FRESH_FOR = 30_000;
const AT_ONCE = 10;

/**
 * The posts of this account, kept up to date while the page is open: a post
 * that is about to go out is looked at every few seconds, and all of them
 * again when the person comes back to the page.
 */
export function usePosts() {
  const [posts, setPosts] = useState<SocialPost[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [since, setSince] = useState<Date | null>(null);
  const latest = useRef<SocialPost[]>([]);
  const start = useRef<Date | null>(null);
  const loadedAt = useRef(0);

  const take = useCallback((fresh: SocialPost[]) => {
    latest.current = mergePosts(latest.current, fresh);
    setPosts(latest.current);
  }, []);

  const loadAll = useCallback(async () => {
    const now = new Date();
    const from = start.current ?? addDays(now, -DAYS_BACK);
    loadedAt.current = now.getTime();
    try {
      take(await fetchPosts(from, addDays(now, DAYS_AHEAD)));
      start.current = from;
      setSince(from);
      setProblem(null);
    } catch (error) {
      loadedAt.current = 0;
      setProblem(errorWords(error));
    }
  }, [take]);

  /** Loads what is older than the posts so far. Says how many there were. */
  const loadBack = useCallback(
    async (from: Date): Promise<number> => {
      const until = start.current;
      if (!until || from >= until) {
        return 0;
      }
      const older = await fetchPosts(from, until);
      take(older);
      start.current = from;
      setSince(from);
      return older.length;
    },
    [take]
  );

  const reload = useCallback(
    async (id: string) => take([await fetchPost(id)]),
    [take]
  );

  useEffect(() => {
    loadAll();
    const comeBack = () => {
      const old = Date.now() - loadedAt.current > FRESH_FOR;
      if (document.visibilityState === "visible" && old) {
        loadAll();
      }
    };
    const look = setInterval(() => {
      if (document.visibilityState !== "visible") {
        return;
      }
      const now = new Date();
      const moving = latest.current.filter((post) => isMoving(post, now));
      for (const post of moving.slice(0, AT_ONCE)) {
        // A look that fails is made up for by the next one.
        reload(post.id).catch(() => undefined);
      }
    }, LOOK_AGAIN);
    document.addEventListener("visibilitychange", comeBack);
    return () => {
      clearInterval(look);
      document.removeEventListener("visibilitychange", comeBack);
    };
  }, [loadAll, reload]);

  return { loadAll, loadBack, posts, problem, reload, since };
}
