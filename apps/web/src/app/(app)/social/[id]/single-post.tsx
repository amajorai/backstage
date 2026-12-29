"use client";

import { useEffect, useState } from "react";
import { fetchPost } from "@/lib/social/api";
import { isMoving } from "@/lib/social/status";
import type { SocialPost } from "@/lib/social/types";
import { PostCard } from "../post-card";

const LOOK_AGAIN = 5000;

/** One post on its own page, looked at again while it is going out. */
export function SinglePost({ first }: { first: SocialPost }) {
  const [post, setPost] = useState(first);
  const { id } = first;

  const reload = async () => setPost(await fetchPost(id));

  const moving = isMoving(post, new Date());
  useEffect(() => {
    if (!moving) {
      return;
    }
    const look = setInterval(() => {
      // A look that fails is made up for by the next one.
      fetchPost(id)
        .then(setPost)
        .catch(() => undefined);
    }, LOOK_AGAIN);
    return () => clearInterval(look);
  }, [id, moving]);

  return (
    <ul className="so-posts">
      <PostCard onChanged={reload} post={post} />
    </ul>
  );
}
