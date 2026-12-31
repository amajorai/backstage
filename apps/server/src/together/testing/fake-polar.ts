import { randomUUID } from "node:crypto";
import { POLAR_API_VERSION, POLAR_BASE } from "../../routes/polar/api";

export const POLAR_TOKEN = "polar-server-token";
const ORGANIZATION = randomUUID();
const PORTAL = "portal-of-";

export interface FakeKey {
  activations: { created_at: string; id: string; label: string }[];
  benefit_id: string;
  customer_id: string;
  expires_at: string | null;
  id: string;
  key: string;
  limit_activations: number | null;
  status: "disabled" | "granted" | "revoked";
}

const say = (status: number, body: unknown = { detail: "Not found" }) =>
  Response.json(body, { status });

/**
 * The parts of Polar the gateway uses, as its documentation for 2026-10 says.
 * It refuses another version, another token and a validation without the
 * organization, as Polar does.
 */
export function startFakePolar(now: () => Date) {
  const customers = new Map<string, string>();
  const keys: FakeKey[] = [];
  const calls: string[] = [];
  const state = {
    /** Runs before a validation is answered. */
    beforeAnswer: async () => {
      // Nothing, unless a test says so.
    },
    down: false,
    failDeactivate: false,
  };

  const shown = (key: FakeKey) => ({
    benefit_id: key.benefit_id,
    customer_id: key.customer_id,
    display_key: `****-${key.key.slice(-6)}`,
    expires_at: key.expires_at,
    id: key.id,
    key: key.key,
    limit_activations: key.limit_activations,
    organization_id: ORGANIZATION,
    status: key.status,
  });
  const activationsOf = (key: FakeKey) =>
    key.activations.map((item) => ({
      ...item,
      license_key_id: key.id,
      meta: {},
      modified_at: null,
    }));

  const find = (body: Record<string, string>) =>
    keys.find(
      (item) => item.key === body.key && body.organization_id === ORGANIZATION
    );

  async function validate(body: Record<string, string>) {
    if (!(body.key && body.organization_id)) {
      return say(422);
    }
    const key = find(body);
    const ended =
      key?.expires_at && Date.parse(key.expires_at) <= now().getTime();
    const activation = key
      ? activationsOf(key).find((item) => item.id === body.activation_id)
      : undefined;
    if (!key || key.status !== "granted" || ended || !activation) {
      return say(404);
    }
    const answer = say(200, { ...shown(key), activation });
    await state.beforeAnswer();
    return answer;
  }

  function deactivate(body: Record<string, string>) {
    if (state.failDeactivate) {
      return say(500, {});
    }
    const key = find(body);
    const left = key?.activations.filter(
      (item) => item.id !== body.activation_id
    );
    if (!(key && left) || left.length === key.activations.length) {
      return say(404);
    }
    key.activations = left;
    return new Response(null, { status: 204 });
  }

  function list(query: URLSearchParams, own: (key: FakeKey) => boolean) {
    const limit = Number(query.get("limit") ?? 10);
    const page = Number(query.get("page") ?? 1);
    const found = keys.filter(own);
    return say(200, {
      items: found.slice((page - 1) * limit, page * limit).map(shown),
      pagination: {
        max_page: Math.ceil(found.length / limit),
        total_count: found.length,
      },
    });
  }

  function answer(url: URL, body: Record<string, string>, token: string) {
    const path = url.pathname;
    if (path === "/v1/customer-portal/license-keys/") {
      const customer = token.slice(PORTAL.length);
      return token.startsWith(PORTAL)
        ? list(url.searchParams, (key) => key.customer_id === customer)
        : say(401);
    }
    if (token !== POLAR_TOKEN) {
      return say(401);
    }
    switch (path) {
      case "/v1/customer-sessions/":
        return say(201, {
          customer_portal_url: "https://polar.test/portal",
          token: `${PORTAL}${body.customer_id}`,
        });
      case "/v1/customers/": {
        const email = url.searchParams.get("email") ?? "";
        const id = customers.get(email);
        return say(200, { items: id ? [{ email, id }] : [] });
      }
      case "/v1/license-keys/": {
        const benefit = url.searchParams.get("benefit_id");
        return list(url.searchParams, (key) => key.benefit_id === benefit);
      }
      case "/v1/license-keys/deactivate":
        return deactivate(body);
      case "/v1/license-keys/validate":
        return validate(body);
      default: {
        const key = keys.find((item) => path === `/v1/license-keys/${item.id}`);
        return key
          ? say(200, { ...shown(key), activations: activationsOf(key) })
          : say(404);
      }
    }
  }

  const ask = async (
    input: Parameters<typeof fetch>[0],
    init?: RequestInit
  ): Promise<Response> => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    calls.push(`${init?.method ?? "GET"} ${url.pathname}`);
    if (url.origin !== POLAR_BASE) {
      throw new Error(`A request went to ${url.origin}, not to Polar.`);
    }
    if (headers.get("polar-version") !== POLAR_API_VERSION) {
      throw new Error("A request to Polar has no version.");
    }
    if (state.down) {
      return say(503, {});
    }
    const token = (headers.get("authorization") ?? "").replace("Bearer ", "");
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    return await answer(url, body, token);
  };

  return {
    calls,
    customers,
    fetch: Object.assign(ask, { preconnect: fetch.preconnect }) as typeof fetch,
    keys,
    state,
  };
}
