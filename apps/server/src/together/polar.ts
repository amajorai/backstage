import { z } from "zod";
import { POLAR_BASE, polarHeaders } from "../routes/polar/api.js";
import { portalSession } from "../routes/polar/portal.js";
import { polarDown, refuse } from "./problem.js";
import type { Together } from "./store.js";

const PATIENCE = 15_000;
const PAGE = 100;
/** Up to 2000 keys of one benefit are searched for the reason of a no. */
const MAX_PAGES = 20;

const activation = z.object({
  created_at: z.string(),
  id: z.string(),
  label: z.string(),
  license_key_id: z.string(),
});
const licenseKey = z.object({
  benefit_id: z.string(),
  display_key: z.string(),
  expires_at: z.string().nullable(),
  id: z.string(),
  key: z.string(),
  limit_activations: z.number().nullable(),
  organization_id: z.string(),
  status: z.string(),
});
const validated = licenseKey.extend({ activation: activation.nullable() });
const detailed = licenseKey.extend({ activations: z.array(activation) });
const listed = z.object({
  items: z.array(licenseKey),
  pagination: z.object({ max_page: z.number() }),
});

export type LicenseKey = z.infer<typeof licenseKey>;
export type TeamKey = z.infer<typeof detailed> & { limit_activations: number };

/**
 * One request to Polar. No answer in time counts as Polar being down. The
 * error says nothing about the request, which can hold a license key.
 */
function askPolar({ fetch: send }: Together): typeof fetch {
  const ask = async (
    input: Parameters<typeof fetch>[0],
    init?: RequestInit
  ): Promise<Response> => {
    try {
      return await send(input, {
        ...init,
        signal: AbortSignal.timeout(PATIENCE),
      });
    } catch {
      throw polarDown();
    }
  };
  return Object.assign(ask, { preconnect: send.preconnect });
}

/** An answer in the shape we know, or Polar counts as down. */
async function readAnswer<T>(
  response: Response,
  schema: z.ZodType<T>
): Promise<T> {
  const body = response.ok ? await response.json().catch(() => null) : null;
  const { data } = schema.safeParse(body);
  if (data === undefined) {
    throw polarDown();
  }
  return data;
}

const read = (together: Together, path: string, token?: string) =>
  askPolar(together)(`${POLAR_BASE}${path}`, {
    headers: polarHeaders(token ?? together.config.polarToken),
  });

const post = (together: Together, path: string, body: unknown) =>
  askPolar(together)(`${POLAR_BASE}${path}`, {
    body: JSON.stringify(body),
    headers: {
      ...polarHeaders(together.config.polarToken),
      "Content-Type": "application/json",
    },
    method: "POST",
  });

async function listKeys(
  together: Together,
  benefitId: string,
  page: number,
  limit = PAGE
) {
  const query = new URLSearchParams({
    benefit_id: benefitId,
    limit: String(limit),
    page: String(page),
  });
  return await readAnswer(
    await read(together, `/v1/license-keys/?${query}`),
    listed
  );
}

/** Polar checks a key only together with the id of our organization. */
async function organizationOf(together: Together): Promise<string | null> {
  for (const benefitId of together.config.benefitIds) {
    if (together.organizationId) {
      break;
    }
    const { items } = await listKeys(together, benefitId, 1, 1);
    together.organizationId = items[0]?.organization_id ?? null;
  }
  return together.organizationId;
}

/** Without a limit on its activations a key would have endless seats. */
function isTeamKey<T extends LicenseKey>(
  { config }: Together,
  key: T
): key is T & { limit_activations: number } {
  if (!config.benefitIds.includes(key.benefit_id)) {
    return false;
  }
  if (key.limit_activations === null) {
    console.error(
      "A license key of a Team benefit has no activation limit, so it gets no seats. Set the limit of the benefit in Polar."
    );
    return false;
  }
  return true;
}

function isRunning({ now }: Together, key: LicenseKey): boolean {
  const end = key.expires_at ? Date.parse(key.expires_at) : null;
  return key.status === "granted" && (end === null || end > now().getTime());
}

/** One key with its activations, or null when Polar has no such key. */
async function readKey(together: Together, id: string) {
  const response = await read(
    together,
    `/v1/license-keys/${encodeURIComponent(id)}`
  );
  return response.status === 404 ? null : await readAnswer(response, detailed);
}

async function findKeyId(
  together: Together,
  key: string
): Promise<string | null> {
  for (const benefitId of together.config.benefitIds) {
    let last = 1;
    for (let page = 1; page <= Math.min(last, MAX_PAGES); page += 1) {
      const { items, pagination } = await listKeys(together, benefitId, page);
      const found = items.find((item) => item.key === key);
      if (found) {
        return found.id;
      }
      last = pagination.max_page;
    }
  }
  return null;
}

export interface Credential {
  activationId: string;
  licenseKey: string;
}

/**
 * Why Polar said no. It answers 404 to a key it does not know, a key that
 * ended and an activation that is gone, so the key itself has to tell.
 */
async function whyNot(
  together: Together,
  { activationId, licenseKey: key }: Credential,
  knownId: string | null
) {
  const id = knownId ?? (await findKeyId(together, key));
  const found = id ? await readKey(together, id) : null;
  if (!(found && isTeamKey(together, found))) {
    return refuse("no_team_plan");
  }
  if (!isRunning(together, found)) {
    return refuse("plan_ended");
  }
  return found.activations.some((item) => item.id === activationId)
    ? // Good after all: the no was wrong, or the key changed in between.
      polarDown()
    : refuse("seat_removed");
}

/**
 * The Team license key behind a credential. Throws the reason when it is not
 * good for a seat. `knownId` is Polar's id of the key when we saw it before.
 */
export async function checkCredential(
  together: Together,
  credential: Credential,
  knownId: string | null
): Promise<LicenseKey & { limit_activations: number }> {
  const organizationId = await organizationOf(together);
  if (!organizationId) {
    // Polar has not one key of a Team plan.
    throw refuse("no_team_plan");
  }
  const { activationId, licenseKey: key } = credential;
  const response = await post(together, "/v1/license-keys/validate", {
    activation_id: activationId,
    key,
    organization_id: organizationId,
  });
  if (response.status === 404 || response.status === 422) {
    throw await whyNot(together, credential, knownId);
  }
  const found = await readAnswer(response, validated);
  if (!isTeamKey(together, found)) {
    throw refuse("no_team_plan");
  }
  if (!isRunning(together, found)) {
    throw refuse("plan_ended");
  }
  if (
    found.activation?.id !== activationId ||
    found.activation.license_key_id !== found.id
  ) {
    throw refuse("seat_removed");
  }
  return found;
}

/** The running Team license keys that the customer with this email owns. */
export async function keysOwnedBy(
  together: Together,
  email: string
): Promise<TeamKey[]> {
  const session = await portalSession(
    email,
    together.config.polarToken,
    askPolar(together)
  );
  if (!session.ok) {
    if (session.status === 404) {
      return [];
    }
    throw polarDown();
  }
  const { items } = await readAnswer(
    await read(
      together,
      `/v1/customer-portal/license-keys/?limit=${PAGE}`,
      session.token
    ),
    z.object({
      items: z.array(z.object({ benefit_id: z.string(), id: z.string() })),
    })
  );
  const keys = await Promise.all(
    items
      .filter((item) => together.config.benefitIds.includes(item.benefit_id))
      .map((item) => readKey(together, item.id))
  );
  return keys.filter(
    (key): key is TeamKey =>
      key !== null && isTeamKey(together, key) && isRunning(together, key)
  );
}

/** Frees one activation. One that is gone already is fine. */
export async function deactivate(
  together: Together,
  key: LicenseKey,
  activationId: string
) {
  const response = await post(together, "/v1/license-keys/deactivate", {
    activation_id: activationId,
    key: key.key,
    organization_id: key.organization_id,
  });
  if (!response.ok && response.status !== 404) {
    throw polarDown();
  }
}
