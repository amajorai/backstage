export interface Session {
  user: { emailVerified: boolean; id: string };
}

/**
 * The id of the signed-in person behind a request, or null when it may not
 * act for them: no session, an address nobody confirmed, or a change that
 * another site tries to make with the person's cookie.
 */
export async function personOf(
  request: Request,
  readSession: (headers: Headers) => Promise<Session | null>,
  origins: readonly string[]
): Promise<string | null> {
  const changes = request.method !== "GET" && request.method !== "HEAD";
  if (changes && request.headers.has("cookie")) {
    const origin = request.headers.get("origin");
    if (!(origin && origins.includes(origin))) {
      return null;
    }
  }
  const session = await readSession(request.headers);
  return session?.user.emailVerified ? session.user.id : null;
}
