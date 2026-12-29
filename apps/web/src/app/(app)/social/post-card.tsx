"use client";

import { toast } from "@yusufceng1z/ding-react";
import { ExternalLink } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import {
  cancelPost,
  confirmTarget,
  errorWords,
  mediaUrl,
  retryTarget,
} from "@/lib/social/api";
import {
  canCancel,
  canEdit,
  postStatus,
  STATUS_WORDS,
} from "@/lib/social/status";
import { formatMoment } from "@/lib/social/time";
import type { SocialMedia, SocialPost, SocialTarget } from "@/lib/social/types";
import {
  click as playClick,
  error as playError,
  success as playSuccess,
} from "@/lib/sounds";
import { ConfirmDialog } from "./confirm-dialog";
import { NetworkMark } from "./network-mark";

/** The picture or video of a post, small. */
function Thumb({ alt, media }: { alt: string; media: SocialMedia }) {
  const words = alt || media.name;
  // The file of a post that went out is only kept for a while.
  const [gone, setGone] = useState(false);
  if (gone) {
    return null;
  }
  return media.kind === "image" ? (
    // biome-ignore lint/performance/noImgElement: a private file of this account
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: only listens for a file that is gone
    <img
      alt={words}
      className="so-thumb"
      height={media.height ?? undefined}
      loading="lazy"
      onError={() => setGone(true)}
      src={mediaUrl(media.id)}
      width={media.width ?? undefined}
    />
  ) : (
    <video
      aria-label={words}
      className="so-thumb"
      muted
      onError={() => setGone(true)}
      playsInline
      preload="metadata"
      src={mediaUrl(media.id)}
    />
  );
}

function TargetRow({
  busy,
  onDo,
  post,
  target,
}: {
  busy: boolean;
  onDo: (work: () => Promise<unknown>, done: string) => Promise<void>;
  post: SocialPost;
  target: SocialTarget;
}) {
  const [asking, setAsking] = useState(false);
  const { accountId, error, link, name, network, status } = target;
  return (
    <li>
      <div className="so-target">
        <NetworkMark network={network} />
        <strong>{name}</strong>
        <span className="so-state" data-state={status}>
          {STATUS_WORDS[status]}
        </span>
        {link ? (
          <a className="so-link" href={link} rel="noreferrer" target="_blank">
            See the post
            <ExternalLink aria-hidden="true" size={14} />
          </a>
        ) : null}
      </div>
      {target.text === post.text ? null : (
        <p className="so-target-text">{target.text || "No caption"}</p>
      )}
      {error ? <p className="so-target-error">{error}</p> : null}
      {status === "failed" ? (
        <button
          className="bh-btn"
          data-size="sm"
          disabled={busy}
          onClick={() =>
            onDo(
              () => retryTarget(post.id, accountId, false),
              `Going out to ${name} now.`
            )
          }
          type="button"
        >
          Post it now
        </button>
      ) : null}
      {status === "unknown" ? (
        <>
          <p className="so-target-text">
            Look at {name} yourself. Backstage does not send it again on its
            own, so it can never be there twice.
          </p>
          <div className="bh-cta-row">
            <button
              className="bh-btn"
              data-size="sm"
              disabled={busy}
              onClick={() =>
                onDo(
                  () => confirmTarget(post.id, accountId),
                  "Noted as posted."
                )
              }
              type="button"
            >
              It is there
            </button>
            <button
              className="bh-btn"
              data-size="sm"
              disabled={busy}
              onClick={() => {
                playClick();
                setAsking(true);
              }}
              type="button"
            >
              It is not there
            </button>
          </div>
          <ConfirmDialog
            action="Send it again"
            body={`If the first one is on ${name} after all, people will see it twice.`}
            busy={busy}
            onConfirm={async () => {
              await onDo(
                () => retryTarget(post.id, accountId, true),
                `Going out to ${name} now.`
              );
              setAsking(false);
            }}
            onOpenChange={setAsking}
            open={asking}
            stay="Not now"
            title="Send this post again?"
          />
        </>
      ) : null}
    </li>
  );
}

/** One post: when, what, where to, how it went, and what can be done. */
export function PostCard({
  onChanged,
  post,
}: {
  /** Reads the post again after something was done with it. */
  onChanged: (id: string) => Promise<void>;
  post: SocialPost;
}) {
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const status = postStatus(post);

  async function run(work: () => Promise<unknown>, done: string) {
    playClick();
    setBusy(true);
    try {
      await work();
      playSuccess();
      toast.success(done);
    } catch (error) {
      playError();
      toast.error(errorWords(error));
    }
    // After a refusal too: the post is then not what the page shows.
    await onChanged(post.id).catch(() => undefined);
    setBusy(false);
  }

  return (
    <li className="so-post" data-state={status}>
      <p className="so-post-head">
        <time dateTime={post.dueAt}>{formatMoment(new Date(post.dueAt))}</time>
      </p>
      <div className="so-post-body">
        {post.media ? <Thumb alt={post.alt} media={post.media} /> : null}
        <p className="so-post-text">{post.text || "No caption"}</p>
      </div>
      <ul className="so-targets">
        {post.targets.map((target) => (
          <TargetRow
            busy={busy}
            key={target.accountId}
            onDo={run}
            post={post}
            target={target}
          />
        ))}
      </ul>
      {canEdit(post) || canCancel(post) ? (
        <div className="bh-cta-row">
          {canEdit(post) ? (
            <Link
              className="bh-btn"
              data-size="sm"
              href={`/social/${post.id}` as Route}
              onClick={playClick}
            >
              {status === "cancelled" ? "Schedule again" : "Edit"}
            </Link>
          ) : null}
          {canCancel(post) ? (
            <button
              className="bh-btn"
              data-size="sm"
              disabled={busy}
              onClick={() => {
                playClick();
                setStopping(true);
              }}
              type="button"
            >
              Cancel post
            </button>
          ) : null}
        </div>
      ) : null}
      <ConfirmDialog
        action="Cancel post"
        body={
          canEdit(post)
            ? "It will not go out. You can schedule it again later."
            : "It will not go out to the accounts that still wait for it."
        }
        busy={busy}
        onConfirm={async () => {
          await run(() => cancelPost(post.id), "Post cancelled.");
          setStopping(false);
        }}
        onOpenChange={setStopping}
        open={stopping}
        stay="Keep it"
        title="Cancel this post?"
      />
    </li>
  );
}
