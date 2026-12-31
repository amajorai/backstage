import { env } from "@backstage/env/web";

const PATIENCE = 60_000;

/** Frees a seat. Null when it worked, else what to tell the person. */
export async function releaseSeat(
  teamId: string,
  memberId: string
): Promise<string | null> {
  try {
    const response = await fetch(
      `${env.NEXT_PUBLIC_SERVER_URL}/api/together/team/release`,
      {
        body: JSON.stringify({ memberId, teamId }),
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        method: "POST",
        signal: AbortSignal.timeout(PATIENCE),
      }
    );
    if (response.ok) {
      return null;
    }
    const body = await response.json().catch(() => null);
    return typeof body?.error === "string"
      ? body.error
      : "We could not free the seat. Try again in a little while.";
  } catch {
    return "We could not reach Backstage. Check your connection and try again.";
  }
}
