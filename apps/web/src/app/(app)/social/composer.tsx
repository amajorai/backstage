"use client";

import { toast } from "@yusufceng1z/ding-react";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Skeleton } from "@/components/skeleton";
import {
  createPost,
  editPost,
  errorWords,
  SocialError,
} from "@/lib/social/api";
import {
  type Draft,
  type DraftProblems,
  draftOf,
  draftProblems,
  hasProblems,
  newDraft,
  savedDraft,
  toBody,
} from "@/lib/social/draft";
import type { SocialAccount, SocialPost } from "@/lib/social/types";
import {
  click as playClick,
  error as playError,
  success as playSuccess,
} from "@/lib/sounds";
import { AccountsField } from "./composer-accounts";
import { CaptionField } from "./composer-caption";
import { MediaField } from "./composer-media";
import { ComposerSample } from "./composer-sample";
import { TimeField } from "./composer-time";

const NO_PROBLEMS: DraftProblems = { accounts: {}, post: [] };

/** Writes a new post, or changes one that has not gone out. */
export function Composer({
  accounts,
  post,
}: {
  accounts: SocialAccount[];
  post?: SocialPost;
}) {
  const router = useRouter();
  const summaryId = useId();
  const summary = useRef<HTMLDivElement>(null);
  // Times are in the visitor's own zone, so the form starts in the browser.
  const [draft, setDraft] = useState<Draft | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [refused, setRefused] = useState<DraftProblems>(NO_PROBLEMS);

  useEffect(() => {
    setDraft(
      (current) =>
        current ??
        (post
          ? draftOf(post, accounts)
          : (savedDraft.read(accounts) ?? newDraft(accounts, new Date())))
    );
  }, [accounts, post]);

  const change = useCallback((part: Partial<Draft>) => {
    setRefused(NO_PROBLEMS);
    setDraft((current) => (current ? { ...current, ...part } : current));
  }, []);

  useEffect(() => {
    if (draft && !post) {
      savedDraft.write(draft);
    }
  }, [draft, post]);

  if (!draft) {
    return (
      <Skeleton label="Loading the form" loading>
        <ComposerSample />
      </Skeleton>
    );
  }

  const found = draftProblems(draft, accounts, new Date());
  // An empty form is not wrong yet. What is written is checked as you write.
  const begun = tried || draft.media !== null || draft.text !== "";
  const inAccounts = {
    ...(begun ? found.accounts : {}),
    ...refused.accounts,
  };
  const forPost = [...(tried ? found.post : []), ...refused.post];

  /** Reads the problems out and shows them, wherever the form was scrolled. */
  function showProblems() {
    playError();
    requestAnimationFrame(() => summary.current?.focus());
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft || busy) {
      return;
    }
    playClick();
    setTried(true);
    const now = new Date();
    if (uploading) {
      setRefused({ accounts: {}, post: ["Wait until the file is uploaded."] });
      showProblems();
      return;
    }
    if (hasProblems(draftProblems(draft, accounts, now))) {
      showProblems();
      return;
    }
    setBusy(true);
    try {
      if (post) {
        await editPost(post.id, post.version, toBody(draft, now));
      } else {
        await createPost(draft.id, toBody(draft, now));
        savedDraft.clear();
      }
      playSuccess();
      toast.success(draft.now ? "Your post is going out." : "Post scheduled.");
      router.push("/social");
      // Drops the pages kept for Back: they hold the post as it was before.
      router.refresh();
    } catch (error) {
      if (!post && error instanceof SocialError && error.status === 409) {
        // This id is taken by a post that is not the one in the form. Pressing
        // again, after reading why, makes a post of its own.
        change({ id: crypto.randomUUID() });
      }
      setRefused({
        accounts: error instanceof SocialError ? error.accounts : {},
        post: [errorWords(error)],
      });
      showProblems();
      setBusy(false);
    }
  }

  const label = post ? "Save changes" : "Schedule post";
  return (
    <form className="so-form" noValidate onSubmit={submit}>
      <AccountsField
        accounts={accounts}
        chosen={draft.accounts}
        onChange={(chosen) => change({ accounts: chosen })}
      />
      <MediaField
        alt={draft.alt}
        media={draft.media}
        onChange={change}
        onUploading={setUploading}
      />
      <CaptionField
        accounts={accounts.filter((account) =>
          draft.accounts.includes(account.id)
        )}
        draft={draft}
        onChange={change}
        problems={inAccounts}
      />
      <TimeField at={draft.at} now={draft.now} onChange={change} />
      <div
        aria-labelledby={forPost.length > 0 ? summaryId : undefined}
        className="so-problems"
        ref={summary}
        role="alert"
        tabIndex={-1}
      >
        {forPost.length > 0 ? (
          <div className="so-note" data-kind="bad" id={summaryId}>
            {forPost.map((problem) => (
              <p key={problem}>{problem}</p>
            ))}
          </div>
        ) : null}
        {tried && forPost.length === 0 && Object.keys(inAccounts).length > 0 ? (
          <div className="so-note" data-kind="bad">
            <p>Some networks will not take this post as it is. See above.</p>
          </div>
        ) : null}
      </div>
      <button
        className="bh-btn so-submit"
        data-look="ink"
        disabled={busy}
        type="submit"
      >
        {draft.now ? "Post now" : label}
      </button>
    </form>
  );
}
