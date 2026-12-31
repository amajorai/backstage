import { env } from "@backstage/env/web";
import type { Team } from "./team";

const PATIENCE = 15_000;

/**
 * The Team plans of the visitor. None when Backstage Together is off or did
 * not answer: the page is then the same as for everybody else.
 */
export async function lookUpTeams(cookie: string | null): Promise<Team[]> {
  try {
    const response = await fetch(
      `${env.NEXT_PUBLIC_SERVER_URL}/api/together/team`,
      {
        cache: "no-store",
        headers: cookie ? { cookie } : {},
        signal: AbortSignal.timeout(PATIENCE),
      }
    );
    return response.ok
      ? ((await response.json()) as { teams: Team[] }).teams
      : [];
  } catch {
    return [];
  }
}
