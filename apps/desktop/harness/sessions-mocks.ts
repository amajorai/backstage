// Stand-ins for the Sessions page (AI projects) in the whole-app harness: the
// ai_projects table, the session folders under app data (graph and images,
// in memory), a Google key for images, and the Gemini image call answered by
// a canvas (`mock-images.ts`). URL switches: ?sessions=empty starts with no
// session; ?imagefail=1 makes every generation fail; ?imageslow=<ms> holds
// every image call that long and ?sessionsslow=<ms> every read of the list
// or of a session (for shots of the loading states); ?sessionsfail=list
// makes the list unreadable and ?sessionsfail=open every session's tree;
// ?imagekey=none leaves no key for images.
//
// app-main.tsx calls `installSessionsMocks()` after `installTauriMocks`. It
// can also be installed from a running harness page:
//   await (await import("/harness/sessions-mocks.ts")).installSessionsMocks()

import { generatedImage, titleCard } from "./mock-images";

type Row = Record<string, unknown>;
type Answer = { value: unknown } | undefined;
interface InvokeOptions {
  headers?: Record<string, string>;
}

const params = new URLSearchParams(window.location.search);
const value = (v: unknown): Answer => ({ value: v });

const SESSIONS_DIR = "/appdata/ai-projects";
const WHITESPACE = /\s+/g;

const sessions: Row[] = [];
const files = new Map<string, Uint8Array>();
const encoder = new TextEncoder();

const dataUrlBytes = (dataUrl: string): Uint8Array =>
  Uint8Array.from(atob(dataUrl.split(",")[1] ?? ""), (c) => c.charCodeAt(0));

/** A saved session: its row, its tree and the images of its generations. */
const seedSession = (
  id: string,
  name: string,
  agoMinutes: number,
  prompts: string[]
): void => {
  const at = Date.now() - agoMinutes * 60_000;
  sessions.push({ id, name, createdAt: at - 3_600_000, updatedAt: at });
  const nodes = prompts.map((prompt, index) => ({
    id: `${id}-node-${index}`,
    parentId: index === 0 ? null : `${id}-node-0`,
    // The layout `computeTreeLayout` gives a root and its children.
    position:
      index === 0
        ? { x: Math.max(0, prompts.length - 2) * 140, y: 0 }
        : { x: (index - 1) * 280, y: 280 },
    prompt,
    autoPrompt: "",
    model: "gemini-2.5-flash-image",
    imageCount: 1,
    timestamp: at - (prompts.length - index) * 60_000,
    ...(index === 0 ? {} : { parentImageIndex: 0 }),
  }));
  nodes.forEach((node, index) => {
    files.set(
      `${SESSIONS_DIR}/${id}/${node.id}_0.webp`,
      dataUrlBytes(titleCard(prompts[index] ?? name, "image/png"))
    );
  });
  files.set(
    `${SESSIONS_DIR}/${id}/graph.json`,
    encoder.encode(
      JSON.stringify({
        schemaVersion: 1,
        nodes,
        activeNodeId: nodes.at(-1)?.id ?? null,
      })
    )
  );
};

const seedSessions = (): void => {
  if (params.get("sessions") === "empty") {
    return;
  }
  seedSession("session-demo", "Launch thumbnail ideas", 30, []);
  seedSession("session-podcast", "Podcast cover", 90, [
    "Podcast cover with two microphones",
    "Warmer light and a bold title",
  ]);
  seedSession("session-banner", "Channel banner", 300, [
    "A wide neon city channel banner",
  ]);
  seedSession("session-shorts", "Shorts covers", 1500, [
    "Vertical cover of a chef flipping pancakes",
    "Add steam and a red title",
    "Night kitchen, blue tones",
  ]);
};

const isSessionPath = (path: unknown): path is string =>
  typeof path === "string" && path.startsWith(SESSIONS_DIR);

/** The ai_projects statements of `ai-project-storage.ts`; undefined for others. */
const sessionSql = (cmd: string, record: Row): Answer => {
  const sql = String(record.query ?? "").replace(WHITESPACE, " ");
  if (!sql.includes("ai_projects")) {
    return undefined;
  }
  const values = (record.values as unknown[]) ?? [];
  if (cmd === "plugin:sql|select") {
    if (params.get("sessionsfail") === "list") {
      throw new Error("database is locked");
    }
    return value(
      [...sessions].sort(
        (a, b) => Number(b.updatedAt ?? 0) - Number(a.updatedAt ?? 0)
      )
    );
  }
  if (sql.startsWith("INSERT")) {
    const [id, name, createdAt, updatedAt] = values;
    sessions.push({ id, name, createdAt, updatedAt });
  } else if (sql.startsWith("UPDATE ai_projects SET name")) {
    // A fourth value is the name the row must still have (`AND name = ?`).
    const [name, updatedAt, id, from] = values;
    const row = sessions.find((entry) => entry.id === id);
    if (row && (values.length < 4 || row.name === from)) {
      Object.assign(row, { name, updatedAt });
    }
  } else if (sql.startsWith("UPDATE ai_projects SET updatedAt")) {
    const [updatedAt, id] = values;
    const row = sessions.find((entry) => entry.id === id);
    if (row) {
      row.updatedAt = updatedAt;
    }
  } else if (sql.startsWith("DELETE")) {
    const index = sessions.findIndex((entry) => entry.id === values[0]);
    if (index >= 0) {
      sessions.splice(index, 1);
    }
  }
  return value([1, 1]);
};

const sessionFile = (
  cmd: string,
  record: Row,
  options?: InvokeOptions
): Answer => {
  if (cmd === "plugin:fs|write_file") {
    const path = decodeURIComponent(options?.headers?.path ?? "");
    if (!isSessionPath(path)) {
      return undefined;
    }
    files.set(path, new Uint8Array(record as unknown as Uint8Array));
    return value(null);
  }
  if (!isSessionPath(record.path)) {
    return undefined;
  }
  const path = record.path;
  switch (cmd) {
    case "plugin:fs|exists":
      return value(
        files.has(path) ||
          [...files.keys()].some((key) => key.startsWith(`${path}/`))
      );
    case "plugin:fs|read_file": {
      if (
        params.get("sessionsfail") === "open" &&
        path.endsWith("/graph.json")
      ) {
        throw new Error("The file is in use by another program.");
      }
      const bytes = files.get(path);
      if (!bytes) {
        throw new Error(`No such file: ${path}`);
      }
      return value(bytes.slice().buffer);
    }
    case "plugin:fs|remove":
      for (const key of [...files.keys()]) {
        if (key === path || key.startsWith(`${path}/`)) {
          files.delete(key);
        }
      }
      return value(null);
    case "plugin:fs|mkdir":
      return value(null);
    default:
      return undefined;
  }
};

interface GeminiPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
}

/**
 * Every Gemini request the harness answered, for checks from a script: the
 * prompt, how many images went with it, and their base64 data.
 */
const imageRequests: {
  prompt: string;
  inputImages: number;
  inputData: string[];
}[] = [];
(window as unknown as Record<string, unknown>).__imageRequests = imageRequests;

const bodies = new Map<string, Uint8Array>();
let generationCounter = 0;

const answerGemini = async (request: Row): Promise<Answer> => {
  const id = String(request.id);
  const body = JSON.parse(String(request.bodyText ?? "{}")) as {
    contents?: { parts?: GeminiPart[] }[];
  };
  const parts = body.contents?.flatMap((entry) => entry.parts ?? []) ?? [];
  const prompt = parts
    .map((part) => part.text ?? "")
    .join(" ")
    .trim();
  const inputs = parts.flatMap((part) =>
    part.inlineData ? [part.inlineData] : []
  );
  imageRequests.push({
    prompt,
    inputImages: inputs.length,
    inputData: inputs.map((input) => input.data),
  });
  if (params.get("imagefail") === "1") {
    bodies.set(
      id,
      encoder.encode(
        JSON.stringify({
          error: {
            code: 429,
            message: "Resource exhausted",
            status: "RESOURCE_EXHAUSTED",
          },
        })
      )
    );
    return value({
      status: 429,
      statusText: "Too Many Requests",
      headers: [["content-type", "application/json"]],
    });
  }
  const slow = Number(params.get("imageslow") ?? 0);
  if (slow > 0) {
    await new Promise((resolve) => setTimeout(resolve, slow));
  }
  const data = await generatedImage(prompt, inputs[0], generationCounter++ % 4);
  bodies.set(
    id,
    encoder.encode(
      JSON.stringify({
        candidates: [
          {
            content: {
              role: "model",
              parts: [{ inlineData: { mimeType: "image/png", data } }],
            },
            finishReason: "STOP",
          },
        ],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 1290,
          totalTokenCount: 1300,
        },
      })
    )
  );
  return value({
    status: 200,
    statusText: "OK",
    headers: [["content-type", "application/json"]],
  });
};

/** The provider transport (`provider-fetch.ts`): one body read, then the end mark. */
const providerHttp = async (cmd: string, record: Row): Promise<Answer> => {
  if (cmd === "provider_http_send") {
    return await answerGemini(record.request as Row);
  }
  if (cmd === "provider_http_read") {
    const id = String(record.id);
    const bytes = bodies.get(id);
    bodies.delete(id);
    if (!bytes) {
      return value(new Uint8Array([1]).buffer);
    }
    const chunk = new Uint8Array(bytes.length + 1);
    chunk.set(bytes);
    chunk[bytes.length] = 0;
    return value(chunk.buffer);
  }
  if (cmd === "provider_http_cancel") {
    return value(null);
  }
  return undefined;
};

const readDelay = async (): Promise<void> => {
  const slow = Number(params.get("sessionsslow") ?? 0);
  if (slow > 0) {
    await new Promise((resolve) => setTimeout(resolve, slow));
  }
};

/** Commands the Sessions stand-ins answer; undefined means "not mine". */
export const sessionsCommand = async (
  cmd: string,
  record: Row,
  options?: InvokeOptions
): Promise<Answer> => {
  if (cmd === "plugin:sql|select" || cmd === "plugin:sql|execute") {
    const answer = sessionSql(cmd, record);
    if (answer && cmd === "plugin:sql|select") {
      await readDelay();
    }
    return answer;
  }
  if (cmd.startsWith("plugin:fs|")) {
    const answer = sessionFile(cmd, record, options);
    if (answer && cmd === "plugin:fs|read_file") {
      await readDelay();
    }
    return answer;
  }
  if (cmd.startsWith("provider_http_")) {
    return await providerHttp(cmd, record);
  }
  if (record.key === "gemini_api_key" && params.get("imagekey") !== "none") {
    if (cmd === "secure_storage_exists") {
      return value(true);
    }
    if (cmd === "secure_storage_retrieve") {
      return value("harness-fake-image-key");
    }
  }
  return undefined;
};

let installed = false;

/**
 * Puts the Sessions stand-ins in front of the harness's other commands and
 * seeds the example sessions. Safe to call twice.
 */
export const installSessionsMocks = async (): Promise<void> => {
  if (installed) {
    return;
  }
  installed = true;
  seedSessions();
  const internals = (
    window as unknown as {
      __TAURI_INTERNALS__: {
        invoke: (
          cmd: string,
          args: unknown,
          options?: InvokeOptions
        ) => Promise<unknown>;
      };
    }
  ).__TAURI_INTERNALS__;
  const next = internals.invoke;
  internals.invoke = async (cmd, args, options) => {
    const answer = await sessionsCommand(cmd, (args ?? {}) as Row, options);
    return answer ? answer.value : next(cmd, args, options);
  };
  // The Google key above only counts once the AI settings look again.
  const { useAiSettingsStore } = await import(
    "../src/stores/use-ai-settings-store"
  );
  await useAiSettingsStore.getState().refreshKeys();
};
