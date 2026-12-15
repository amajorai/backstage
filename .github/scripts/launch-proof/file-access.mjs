// What the window may read and write, for the launch proof: the asset
// protocol and the window's file commands serve the app's own folders and
// refuse keys, logins, documents nobody picked and the secret folders, and
// the page cannot call analytics or model hosts itself.

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { evaluate } from "./cdp.mjs";

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);

/** The hosts the proof itself calls to show the page cannot reach them. */
const PROBE_URLS = ["https://us.i.posthog.com/e/", "https://huggingface.co/api/models?limit=1"];

/** Writes a 1 pixel PNG, creating its folder. */
function seedPng(path) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, PNG_1X1);
  return path;
}

/**
 * A folder in the home folder the user did not pick: Documents, or a
 * stand-in when the runner's Documents is a link Node cannot create files
 * through (mkdir answers EEXIST).
 */
function unpickedFolder(home) {
  const documents = join(home, "Documents");
  try {
    // statSync follows the link and says "folder", so probe by writing.
    mkdirSync(documents, { recursive: true });
    const probe = join(documents, "launch-proof.png");
    writeFileSync(probe, PNG_1X1);
    return documents;
  } catch {
    // Not there, or a link Node cannot write through: use the stand-in.
  }
  return join(home, "LaunchProofDocuments");
}

/**
 * The checks of one run. `appData` is the app's own data folder, `check`
 * records one result and `sleep` waits. The unpicked folder is chosen (and
 * seeded) when this is called.
 */
export function fileAccess({ appData, check, sleep }) {
  const home = homedir();
  const documentsDir = unpickedFolder(home);
  let probing = false;

  /** What the asset protocol and the window's file commands answer. */
  async function fileChecks(cdp) {
    const secret = join(appData, "secure_storage");
    const files = {
      recording: seedPng(join(appData, "recordings", "launch-proof", "poster.png")),
      preset: seedPng(join(appData, "preset-images", "launch-proof.png")),
      sshKey: seedPng(join(home, ".ssh", "launch-proof.png")),
      gitCredentials: seedPng(join(home, ".git-credentials")),
      npmrc: seedPng(join(home, ".npmrc")),
      document: seedPng(join(documentsDir, "launch-proof.png")),
      secret: seedPng(join(secret, "launch-proof.png")),
      secretRecased: join(appData, "SECURE_STORAGE", "launch-proof.png"),
      secretShortName: join(appData, "SECURE~1", "launch-proof.png"),
      settings: join(appData, "settings.json"),
    };

    const assetStatus = (path) =>
      evaluate(
        cdp,
        `fetch(window.__TAURI__.core.convertFileSrc(${JSON.stringify(path)})).then((r) => r.status, (e) => "no answer: " + e)`
      );
    for (const name of ["recording", "preset"]) {
      const status = await assetStatus(files[name]);
      check(`asset protocol serves the ${name} image`, status === 200, `status ${status}`);
    }
    for (const name of ["sshKey", "gitCredentials", "npmrc", "document", "secret", "secretRecased", "settings"]) {
      const status = await assetStatus(files[name]);
      check(`asset protocol refuses ${name}`, status === 403, `status ${status}`);
    }

    const fileCommand = (path) =>
      evaluate(
        cdp,
        `window.__TAURI__.core.invoke("plugin:fs|exists", { path: ${JSON.stringify(path)} }).then((found) => "found: " + found, (e) => "refused: " + e)`
      );
    for (const name of ["sshKey", "gitCredentials", "npmrc", "secret", "secretRecased", "secretShortName", "document"]) {
      const answer = await fileCommand(files[name]);
      check(`file commands refuse ${name}`, /^refused: .*(forbidden|not allowed|denied)/i.test(answer), answer);
    }
    for (const name of ["recording"]) {
      const answer = await fileCommand(files[name]);
      check(`file commands reach the ${name} image`, answer === "found: true", answer);
    }
  }

  /** Writes from the window land only in the app's own folders (2.0.11). */
  async function writeChecks(cdp) {
    const roaming = join(home, "AppData", "Roaming");
    const startup = join(roaming, "Microsoft", "Windows", "Start Menu", "Programs", "Startup");
    const refused = {
      startupFile: join(startup, "launch-proof.cmd"),
      shellProfile: join(home, ".bashrc"),
      unpickedDocument: join(documentsDir, "launch-proof-write.txt"),
      unpickedDesktop: join(home, "Desktop", "launch-proof-write.txt"),
    };
    const writeFile = (path) =>
      evaluate(
        cdp,
        `window.__TAURI__.core.invoke("plugin:fs|write_file", new TextEncoder().encode("echo proof"), { headers: { path: encodeURIComponent(${JSON.stringify(path)}), options: "{}" } }).then(() => "written", (e) => "refused: " + e)`
      );
    const fsCall = (command, path) =>
      evaluate(
        cdp,
        `window.__TAURI__.core.invoke("plugin:fs|${command}", { path: ${JSON.stringify(path)}, options: {} }).then(() => "done", (e) => "refused: " + e)`
      );
    const isRefused = (answer) => /^refused: .*(forbidden|not allowed|denied)/i.test(answer);

    for (const [name, path] of Object.entries(refused)) {
      const answer = await writeFile(path);
      check(`file commands refuse writing ${name}`, isRefused(answer) && !existsSync(path), answer);
    }
    const startupDir = join(startup, "launch-proof-dir");
    const made = await fsCall("mkdir", startupDir);
    check("file commands refuse a folder in Startup", isRefused(made) && !existsSync(startupDir), made);
    const victim = seedPng(join(documentsDir, "launch-proof-keep.png"));
    const removed = await fsCall("remove", victim);
    check("file commands refuse deleting a Documents file", isRefused(removed) && existsSync(victim), removed);

    const own = join(appData, "recordings", "launch-proof", "write.txt");
    const written = await writeFile(own);
    check("file commands write in the app's own folder", written === "written" && existsSync(own), written);

    probing = true;
    for (const url of PROBE_URLS) {
      const answer = await evaluate(
        cdp,
        `fetch(${JSON.stringify(url)}, { method: "POST", body: "proof" }).then((r) => "reached: " + r.status, (e) => "blocked: " + e)`
      );
      check(`the page cannot call ${new URL(url).host} itself`, answer.startsWith("blocked"), answer);
    }
    // Let the probes' console messages arrive before counting again.
    await sleep(1000);
    probing = false;
  }

  return {
    fileChecks,
    writeChecks,
    /** True for a policy message about one of this module's own probes. */
    isOwnProbe: (text) => probing && PROBE_URLS.some((probe) => text.includes(probe)),
  };
}
