import { targetProblems } from "@backstage/social/check";
import { fromField, inAnHour, toField } from "./time";
import type { PostBody, SocialAccount, SocialMedia, SocialPost } from "./types";

/** What the composer holds while a post is being written. */
export interface Draft {
  accounts: string[];
  alt: string;
  /** The date and time field, in the time zone of this computer. */
  at: string;
  /** The id of the post to be, so sending the form twice makes one post. */
  id: string;
  media: SocialMedia | null;
  /** Post at once instead of at the time in the field. */
  now: boolean;
  /** Captions written for one account. The others use the shared one. */
  own: Record<string, string>;
  text: string;
}

const MINUTE = 60_000;
const SAVED = "backstage-social-draft";

export function newDraft(accounts: readonly SocialAccount[], now: Date): Draft {
  const usable = accounts.filter((account) => account.status === "ok");
  return {
    accounts: usable.length === 1 ? usable.map((account) => account.id) : [],
    alt: "",
    at: toField(inAnHour(now)),
    id: crypto.randomUUID(),
    media: null,
    now: false,
    own: {},
    text: "",
  };
}

/** A post that is already scheduled, ready to be changed. */
export function draftOf(
  post: SocialPost,
  accounts: readonly SocialAccount[]
): Draft {
  const linked = new Set(accounts.map((account) => account.id));
  const targets = post.targets.filter((target) => linked.has(target.accountId));
  return {
    accounts: targets.map((target) => target.accountId),
    alt: post.alt,
    at: toField(new Date(post.dueAt)),
    id: post.id,
    media: post.media,
    now: false,
    own: Object.fromEntries(
      targets
        .filter((target) => target.text !== post.text)
        .map((target) => [target.accountId, target.text])
    ),
    text: post.text,
  };
}

export function captionFor(draft: Draft, accountId: string): string {
  return draft.own[accountId] ?? draft.text;
}

export interface DraftProblems {
  accounts: Record<string, string[]>;
  /** What is wrong with the post as a whole. */
  post: string[];
}

/** Everything that would stop this post, in words for the person writing. */
export function draftProblems(
  draft: Draft,
  accounts: readonly SocialAccount[],
  now: Date
): DraftProblems {
  const post: string[] = [];
  if (draft.accounts.length === 0) {
    post.push("Choose at least one account.");
  }
  const due = fromField(draft.at);
  if (!(draft.now || due)) {
    post.push("Choose a day and a time.");
  } else if (!draft.now && due && due.getTime() < now.getTime() - MINUTE) {
    post.push("This time has passed. Choose a later one.");
  }
  const found: Record<string, string[]> = {};
  for (const account of accounts) {
    if (!draft.accounts.includes(account.id)) {
      continue;
    }
    const wrong = targetProblems({
      alt: draft.alt.trim(),
      limits: account.limits,
      media: draft.media,
      network: account.network,
      text: captionFor(draft, account.id),
    });
    if (wrong.length > 0) {
      found[account.id] = wrong;
    }
  }
  return { accounts: found, post };
}

export function hasProblems(problems: DraftProblems): boolean {
  return problems.post.length > 0 || Object.keys(problems.accounts).length > 0;
}

export function toBody(draft: Draft, now: Date): PostBody {
  const due = draft.now ? now : (fromField(draft.at) ?? now);
  return {
    alt: draft.media ? draft.alt.trim() : "",
    dueAt: due.toISOString(),
    mediaId: draft.media?.id ?? null,
    targets: draft.accounts.map((accountId) => ({
      accountId,
      text: captionFor(draft, accountId),
    })),
    text: draft.text,
  };
}

/**
 * The unfinished new post of this tab. It is there again after a reload or
 * Back and Forward, and gone when the tab closes.
 */
export const savedDraft = {
  clear: () => sessionStorage.removeItem(SAVED),
  read: (accounts: readonly SocialAccount[]): Draft | null => {
    try {
      const draft = JSON.parse(
        sessionStorage.getItem(SAVED) ?? "null"
      ) as Draft | null;
      if (!draft) {
        return null;
      }
      const linked = new Set(accounts.map((account) => account.id));
      return {
        ...draft,
        accounts: draft.accounts.filter((id) => linked.has(id)),
      };
    } catch {
      return null;
    }
  },
  write: (draft: Draft) => sessionStorage.setItem(SAVED, JSON.stringify(draft)),
};
