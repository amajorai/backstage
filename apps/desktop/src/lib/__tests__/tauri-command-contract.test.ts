import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { BRIA_MODEL_COMMANDS } from "@/lib/bria-models";

// Every `invoke` of the window against the Rust side (`src-tauri/src`). A
// renamed command or argument compiles on both sides and fails only in the
// built app, so this test reads both sources: each called command is
// registered in `generate_handler!`, each argument object sends exactly the
// parameters the command takes (Tauri maps camelCase keys to snake_case
// parameters), and the commands that exist only in builds with a Cargo
// feature are called only from the modules that ask for the feature first.
// The studio commands have their own, deeper test (`native-contract.test.ts`).

const DESKTOP = join(import.meta.dir, "../../..");
const WINDOW_SRC = join(DESKTOP, "src");
const TAURI_SRC = join(DESKTOP, "src-tauri/src");

const filesUnder = (dir: string, extensions: string[]): string[] => {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name !== "__tests__" && name !== "node_modules") {
        found.push(...filesUnder(path, extensions));
      }
    } else if (
      extensions.some((extension) => name.endsWith(extension)) &&
      !name.includes(".test.") &&
      !name.endsWith("_tests.rs")
    ) {
      found.push(path);
    }
  }
  return found;
};

const windowFiles = filesUnder(WINDOW_SRC, [".ts", ".tsx"]).map((path) => ({
  file: relative(WINDOW_SRC, path).replaceAll("\\", "/"),
  source: readFileSync(path, "utf8"),
}));
const rust = filesUnder(TAURI_SRC, [".rs"])
  .map((path) => readFileSync(path, "utf8"))
  .join("\n");
const libRs = readFileSync(join(TAURI_SRC, "lib.rs"), "utf8");

// ---------------------------------------------------------------------------
// Rust side
// ---------------------------------------------------------------------------

const HANDLER_LIST = /generate_handler!\[([\s\S]*?)\]\)/;
const HANDLER_ENTRY = /(#\[cfg\(feature = "([\w-]+)"\)\]\s*)?([\w:]+),/g;

interface Registered {
  command: string;
  /** The Cargo feature without which the command is not registered. */
  feature: string | null;
}

const registered = (): Registered[] => {
  const list = HANDLER_LIST.exec(libRs)?.[1] ?? "";
  return [...list.matchAll(HANDLER_ENTRY)].map((match) => ({
    command: match[3].split("::").at(-1) ?? match[3],
    feature: match[2] ?? null,
  }));
};

/** Splits a list at the commas outside of `<...>`, `(...)` and `{...}`. */
const splitTopLevel = (list: string): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of list) {
    if ("<({[".includes(char)) {
      depth += 1;
    } else if (">)}]".includes(char)) {
      depth -= 1;
    }
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
};

const SNAKE_LETTER = /_([a-z])/g;

const camel = (snake: string): string =>
  snake.replace(SNAKE_LETTER, (_, letter: string) => letter.toUpperCase());

/** Types Tauri fills in itself; the window never sends them (`TauriState` is an alias). */
const INJECTED =
  /^(tauri::)?(AppHandle|State<|TauriState<|Window|Webview|WebviewWindow|ipc::Request|Request<)/;

/** Webview parameters of a command as the window spells them, or null. */
const commandParams = (command: string): string[] | null => {
  const match = new RegExp(
    `#\\[tauri::command\\]\\s*(?:pub(?:\\(crate\\))? )?(?:async )?fn ${command}\\s*(?:<[^>]*>)?\\s*\\(([^)]*)\\)`
  ).exec(rust);
  if (!match) {
    return null;
  }
  return splitTopLevel(match[1])
    .map((part) => {
      const colon = part.indexOf(":");
      return {
        param: part.slice(0, colon).replace("mut ", "").trim(),
        type: part.slice(colon + 1).trim(),
      };
    })
    .filter(({ type }) => !INJECTED.test(type))
    .map(({ param }) => camel(param));
};

// ---------------------------------------------------------------------------
// Window side
// ---------------------------------------------------------------------------

/** `invoke("name")` or `invoke<T>("name", { ... })`, also across lines. */
const INVOKE_CALL =
  /\binvoke(?:<[^(]*?>)?\(\s*"([a-z0-9_]+)"\s*(?:,\s*(\{[^;]*?\})\s*)?[,)]/g;

interface Call {
  file: string;
  command: string;
  /** Sent keys, or null when the arguments are not an object literal. */
  keys: string[] | null;
}

const objectKeys = (literal: string): string[] =>
  splitTopLevel(literal.trim().slice(1, -1)).map((entry) =>
    entry.split(":")[0].trim().replace("...", "")
  );

const calls: Call[] = windowFiles.flatMap(({ file, source }) =>
  [...source.matchAll(INVOKE_CALL)].map((match) => ({
    file,
    command: match[1],
    keys: match[2] ? objectKeys(match[2]) : [],
  }))
);

const quotedIn = (name: string): string[] =>
  windowFiles
    .filter(({ source }) => source.includes(`"${name}"`))
    .map(({ file }) => file);

// ---------------------------------------------------------------------------
// Contract
// ---------------------------------------------------------------------------

describe("Tauri commands called by the window", () => {
  const commands = registered();

  test("the generate_handler list and the calls are found", () => {
    expect(commands.length).toBeGreaterThan(80);
    expect(calls.length).toBeGreaterThan(80);
  });

  test("every called command is registered", () => {
    const names = new Set(commands.map((entry) => entry.command));
    const missing = calls
      .filter((call) => !names.has(call.command))
      .map((call) => `${call.file}: ${call.command}`);
    expect(missing).toEqual([]);
  });

  test("every call sends exactly the parameters its command takes", () => {
    const wrong = calls.flatMap((call) => {
      const params = commandParams(call.command);
      if (params === null) {
        return [`${call.file}: ${call.command} has no #[tauri::command] fn`];
      }
      const keys = call.keys ?? [];
      const unknown = keys.filter((key) => !params.includes(key));
      const unsent = params.filter((param) => !keys.includes(param));
      return unknown.length + unsent.length > 0
        ? [
            `${call.file}: ${call.command} sends [${keys}] but takes [${params}]`,
          ]
        : [];
    });
    expect(wrong).toEqual([]);
  });

  test("the BRIA model commands are registered with the bria feature", () => {
    const bria = commands.filter((entry) => entry.feature === "bria");
    for (const model of Object.values(BRIA_MODEL_COMMANDS)) {
      for (const command of [model.status, model.download]) {
        expect(bria.map((entry) => entry.command)).toContain(command);
      }
      expect(rust).toContain(`"${model.progress}"`);
    }
    expect(commandParams("download_bria_model")).toEqual([]);
    // The Hugging Face token stays in Rust: the window never sends it.
    expect(commandParams("download_bria_v2_model")).toEqual([]);
  });
});

describe("commands of an optional Cargo feature", () => {
  // Release builds leave `bria` out, and macOS Intel builds leave
  // `local-embeddings` out. These modules ask `is_bria_available` or
  // `local_embeddings_available` before they call such a command.
  const CHECKED_CALLERS: Record<string, string[]> = {
    bria: ["lib/bria-models.ts", "lib/bg-removal-pipeline.ts"],
    "local-embeddings": ["lib/local-embedding.ts"],
  };

  test("every feature with optional commands has its checked callers", () => {
    const features = new Set(
      registered()
        .map((entry) => entry.feature)
        .filter((feature) => feature !== null)
    );
    expect([...features].sort()).toEqual(Object.keys(CHECKED_CALLERS).sort());
  });

  test("are named only in the modules that check the feature first", () => {
    const outside = registered()
      .filter((entry) => entry.feature !== null)
      .flatMap((entry) =>
        quotedIn(entry.command)
          .filter(
            (file) => !CHECKED_CALLERS[entry.feature ?? ""]?.includes(file)
          )
          .map((file) => `${file}: ${entry.command} (${entry.feature})`)
      );
    expect(outside).toEqual([]);
  });
});
