/** What a person did that cannot be done, in words to show them. */
export class SocialProblem extends Error {
  /** What is wrong with the post, for each account it was meant for. */
  readonly accounts: Record<string, string[]> | undefined;
  readonly status: 400 | 404 | 409 | 413 | 429 | 502;

  constructor(
    status: SocialProblem["status"],
    message: string,
    accounts?: Record<string, string[]>
  ) {
    super(message);
    this.name = "SocialProblem";
    this.accounts = accounts;
    this.status = status;
  }
}

/**
 * Why a network did not take a post.
 *
 * - refused: it said no; nothing was posted and trying again changes nothing
 * - later: nothing was posted, and it is worth another try
 * - unlinked: the login ended; nothing was posted
 * - unknown: no clear answer, so the post may or may not be public
 */
export type FailureKind = "refused" | "later" | "unlinked" | "unknown";

export class NetworkFailure extends Error {
  readonly kind: FailureKind;

  constructor(kind: FailureKind, message: string) {
    super(message);
    this.name = "NetworkFailure";
    this.kind = kind;
  }
}
