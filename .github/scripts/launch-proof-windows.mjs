// Launch proof for the Windows app (run with Bun on a Windows runner).
//
// Starts the real app with a DevTools port on its WebView2 and checks, in
// the running window:
//   1. the interface paints and no script fails,
//   2. nothing the app loads is blocked by the content security policy
//      (tauri.conf.json app.security.csp),
//   3. the asset protocol serves recordings and preset images and refuses
//      keys, documents and the secret folders (assetProtocol.scope),
//   4. the window's file commands refuse the secret folders
//      (src-tauri/src/secret_folders.rs),
//   4b. writes, folders and deletes from the window land only in the app's
//      own folders (Startup, shell profiles, unpicked Documents refused),
//      and the page cannot call analytics or Hugging Face hosts itself,
//   5. Home, Sessions, My Channel, Discovery, Generate and Settings open,
//      in dark and in light.
// Screenshots (1440 wide) and report.json go to the output folder. Exit
// code 1 when a check fails.
//
// Usage: bun launch-proof-windows.mjs <setup.exe or app.exe> <output folder>
// A file named *setup*.exe is installed silently first (NSIS /S) and the
// installed app is started; any other exe is started as it is.
//
// A released build takes no browser switches from outside (see
// src-tauri/src/webview_args.rs), so it has no DevTools port. For a setup
// file the proof is therefore: it installs, the app starts, its window
// stays open, and a picture of the desktop shows it, once with Windows in
// dark and once in light. Checks 1 to 5 need a debug build.
//
// Both runs also print how long the start took and how much memory the app
// and its WebView2 use. Those are numbers to compare, not checks. One start
// is too noisy to compare, so for a setup file five short starts follow the
// two checked ones: the first start after the install is printed apart, the
// later ones as their middle and range (launch-proof/launches.mjs).

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { connect, evaluate, waitFor } from "./launch-proof/cdp.mjs";
import { fileAccess } from "./launch-proof/file-access.mjs";
import { launchNumbers } from "./launch-proof/launches.mjs";

const [exeArg, outArg] = process.argv.slice(2);
if (!(exeArg && outArg)) {
  console.error("Usage: bun launch-proof-windows.mjs <setup.exe or app.exe> <output folder>");
  process.exit(2);
}

const PORT = 9333;
const APP_ID = "com.backstage.desktop";
const APP_EXE = "backstage.exe";
const BROWSER_ARGS = `--remote-debugging-port=${PORT} --remote-allow-origins=*`;
const READY = '[aria-label="Open a new tab"]';
/** The starts after the checked ones, only for the numbers. */
const EXTRA_STARTS = 5;
/** Every start's memory is read this long after its window, to compare them. */
const SETTLE_MS = 10_000;

const out = resolve(outArg);
mkdirSync(out, { recursive: true });
const appData = join(process.env.APPDATA, APP_ID);

const report = {
  checks: [],
  cspViolations: [],
  exceptions: [],
  consoleErrors: [],
  screenshots: [],
  measured: {},
};

function check(name, ok, detail = "") {
  report.checks.push({ name, ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
}

/** Prints and keeps a number of this run. It never fails the proof. */
function measured(name, value) {
  report.measured[name] = value;
  console.log(`     ${name}: ${value}`);
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const sleepUntil = (time) => sleep(Math.max(0, time - Date.now()));

/** Checks 3, 4 and 4b: what the window may read and write. */
const access = fileAccess({ appData, check, sleep });

/** Installs the setup silently and returns the installed app's path. */
function install(setup) {
  console.log(`Installing ${basename(setup)}`);
  const result = spawnSync(setup, ["/S"], { stdio: "inherit" });
  if (result.status !== 0) {
    throw new Error(`The setup ended with code ${result.status}`);
  }
  const places = [
    join(process.env.LOCALAPPDATA, "Backstage", APP_EXE),
    join(process.env.ProgramFiles, "Backstage", APP_EXE),
  ];
  const found = places.find((place) => existsSync(place));
  if (!found) {
    throw new Error(`The installed app was not found in: ${places.join(", ")}`);
  }
  return found;
}

/**
 * Starts the app with the DevTools port. A debug build takes the switches
 * from the environment variable (src-tauri/src/webview_args.rs); WebView2
 * also reads them from the per-user policy key, by the app's file name.
 */
function start(exe, logName = "app-output.log") {
  spawnSync("reg", [
    "add",
    "HKCU\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments",
    "/v",
    basename(exe),
    "/t",
    "REG_SZ",
    "/d",
    BROWSER_ARGS,
    "/f",
  ]);
  const log = openSync(join(out, logName), "w");
  return spawn(exe, [], {
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: BROWSER_ARGS, RUST_BACKTRACE: "1" },
    stdio: ["ignore", log, log],
  });
}

/** Runs one PowerShell command and returns what it printed. */
function powershell(command) {
  const result = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", command], {
    encoding: "utf8",
  });
  return `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
}

/** A picture of the whole desktop; true when the file was written. */
function desktopShot(name) {
  const file = join(out, `${name}.png`);
  powershell(
    `Add-Type -AssemblyName System.Windows.Forms,System.Drawing;
     $area = [System.Windows.Forms.SystemInformation]::VirtualScreen;
     $picture = New-Object System.Drawing.Bitmap $area.Width, $area.Height;
     $canvas = [System.Drawing.Graphics]::FromImage($picture);
     $canvas.CopyFromScreen($area.Left, $area.Top, 0, 0, $picture.Size);
     $picture.Save('${file.replaceAll("'", "''")}', [System.Drawing.Imaging.ImageFormat]::Png)`
  );
  const written = existsSync(file);
  if (written) {
    report.screenshots.push(`${name}.png`);
  }
  return written;
}

/** Windows' own light or dark setting, which the app follows. */
function setWindowsTheme(theme) {
  const light = theme === "light" ? "1" : "0";
  for (const value of ["AppsUseLightTheme", "SystemUsesLightTheme"]) {
    spawnSync("reg", [
      "add",
      "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize",
      "/v",
      value,
      "/t",
      "REG_DWORD",
      "/d",
      light,
      "/f",
    ]);
  }
}

/** The title of the app's main window, or "" while it has none. */
const windowTitle = (pid) =>
  powershell(
    `$found = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if ($found -and $found.MainWindowHandle -ne 0) { $found.MainWindowTitle }`
  );

/**
 * Waits for the app's window and says how long after the start of its process
 * Windows had it, in ms. What the window shows can still be loading then.
 * "at most": the window was there at the first look, so it opened earlier.
 */
const windowTime = (pid) =>
  powershell(
    `$app = Get-Process -Id ${pid} -ErrorAction Stop; $early = 'at most ';
     while (-not $app.HasExited -and $app.MainWindowHandle -eq 0 -and ((Get-Date) - $app.StartTime).TotalSeconds -lt 90) { $early = ''; Start-Sleep -Milliseconds 50; $app.Refresh() }
     if ($app.HasExited -or $app.MainWindowHandle -eq 0) { 'no window' } else { '{0}{1:0} ms' -f $early, ((Get-Date) - $app.StartTime).TotalMilliseconds }`
  );

/**
 * The memory of the app and every process under it (its WebView2). The
 * working set counts memory the processes share once for each of them.
 */
const memoryUse = (pid) =>
  powershell(
    `$all = Get-CimInstance Win32_Process; $ids = @(${pid});
     do { $before = $ids.Count; $ids = @($all | Where-Object { $ids -contains $_.ProcessId -or $ids -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId }) } while ($ids.Count -gt $before);
     $tree = $all | Where-Object { $ids -contains $_.ProcessId };
     '{0:0} MB private, {1:0} MB working set, {2} processes' -f (($tree | Measure-Object PrivatePageCount -Sum).Sum / 1MB), (($tree | Measure-Object WorkingSetSize -Sum).Sum / 1MB), $ids.Count`
  );

/**
 * The proof for a released build: per theme, the app starts, shows its
 * window, keeps running for half a minute, and the desktop is photographed.
 * Then a few short starts, for the numbers only.
 */
async function releaseWalk(exe) {
  console.log(powershell("Set-DisplayResolution -Width 1920 -Height 1080 -Force"));
  const numbers = launchNumbers();
  for (const theme of ["dark", "light"]) {
    setWindowsTheme(theme);
    const app = start(exe);
    const opened = windowTime(app.pid);
    const openedAt = Date.now();
    measured(`release, ${theme}: start to window`, opened);
    let title = "";
    for (let second = 0; second < 90 && app.exitCode === null && !title; second++) {
      await sleep(1000);
      title = windowTitle(app.pid);
    }
    check(`release, ${theme}: the app window opens`, Boolean(title), title || `exit code ${app.exitCode}`);
    const checkedAt = Date.now();
    await sleepUntil(openedAt + SETTLE_MS);
    numbers.add(opened, memoryUse(app.pid));
    await sleepUntil(checkedAt + 30_000);
    const alive = app.exitCode === null;
    check(`release, ${theme}: the app is still running after 30 s`, alive, alive ? "" : `exit code ${app.exitCode}`);
    measured(`release, ${theme}: memory after 30 s`, memoryUse(app.pid));
    check(`release, ${theme}: desktop picture taken`, desktopShot(`release-${theme}-01-home`));
    spawnSync("taskkill", ["/PID", String(app.pid), "/T", "/F"]);
    await sleep(3000);
  }
  for (let extra = 0; extra < EXTRA_STARTS; extra++) {
    const app = start(exe, "app-output-extra.log");
    const opened = windowTime(app.pid);
    const openedAt = Date.now();
    await sleepUntil(openedAt + SETTLE_MS);
    numbers.add(opened, memoryUse(app.pid));
    spawnSync("taskkill", ["/PID", String(app.pid), "/T", "/F"]);
    // Waiting for a window that does not come takes 90 s each time.
    if (opened === "no window") {
      break;
    }
    await sleep(3000);
  }
  report.starts = numbers.print(measured, `memory ${SETTLE_MS / 1000} s after its window`);
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
}

/** The DevTools target of the app's main window. */
async function mainTarget(app) {
  let last = "no answer from the DevTools port";
  for (let second = 0; second < 120; second++) {
    if (app.exitCode !== null) {
      throw new Error(`The app ended during startup with code ${app.exitCode}`);
    }
    try {
      const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const pages = targets.filter((target) => target.type === "page");
      last = `targets: ${JSON.stringify(targets.map((target) => [target.type, target.url]))}`;
      const main = pages.find((page) => /^https?:\/\/tauri\.localhost\/?(index\.html)?$/.test(page.url));
      if (main) {
        return main;
      }
    } catch (error) {
      last = String(error);
    }
    await sleep(1000);
  }
  throw new Error(`The app window did not show up on the DevTools port: ${last}`);
}


/** Collects script errors and policy blocks for the whole run. */
function listen(cdp) {
  cdp.on((method, params) => {
    if (method === "Log.entryAdded") {
      const { level, text, url } = params.entry;
      if (/content security policy/i.test(text)) {
        // The proof's own probes are meant to be blocked: those are checked
        // on their own, not counted as the app's violations.
        const ownProbe = access.isOwnProbe(text);
        if (!ownProbe) {
          report.cspViolations.push({ from: "log", text, url });
        }
      } else if (level === "error") {
        report.consoleErrors.push(`${text} ${url ?? ""}`.trim());
      }
    } else if (method === "Runtime.exceptionThrown") {
      const details = params.exceptionDetails;
      report.exceptions.push(details.exception?.description ?? details.text);
    } else if (method === "Runtime.consoleAPICalled" && params.type === "error") {
      report.consoleErrors.push(
        params.args.map((arg) => arg.value ?? arg.description ?? arg.type).join(" ")
      );
    }
  });
}

async function screenshot(cdp, name) {
  try {
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(out, `${name}.png`), Buffer.from(data, "base64"));
    report.screenshots.push(`${name}.png`);
  } catch (error) {
    check(`screenshot ${name}`, false, String(error));
  }
}

/** A real mouse click in the middle of the element the expression finds. */
async function click(cdp, expression) {
  const point = await evaluate(
    cdp,
    `(() => {
      const el = ${expression};
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      const box = el.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    })()`
  );
  if (!point) {
    return false;
  }
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
  for (const type of ["mousePressed", "mouseReleased"]) {
    await cdp.send("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
  }
  return true;
}

// An item can carry a pill after its name ("Sessions" then "Experimental").
const menuItem = (label) =>
  `[...document.querySelectorAll('[role="menuitem"]')].find((el) => el.textContent.trim().startsWith(${JSON.stringify(label)}))`;

/** Opens a page from the tab strip's "+" menu and takes its screenshot. */
async function openPage(cdp, theme, index, label) {
  const name = `${theme}-${String(index).padStart(2, "0")}-${label.toLowerCase().replaceAll(" ", "-")}`;
  const opened =
    (await click(cdp, `document.querySelector(${JSON.stringify(READY)})`)) &&
    (await waitFor(cdp, `Boolean(${menuItem(label)})`, 10_000)) &&
    (await click(cdp, menuItem(label)));
  await sleep(4000);
  await screenshot(cdp, name);
  if (!opened) {
    check(`${theme}: ${label} opens`, false, "not offered in the new tab menu");
    return;
  }
  const shown =
    label === "Settings"
      ? await evaluate(cdp, `Boolean(document.querySelector('[role="dialog"]'))`)
      : await evaluate(
          cdp,
          `[...document.querySelectorAll('[role="tab"][aria-selected="true"]')].some((tab) => tab.textContent.includes(${JSON.stringify(label)}))`
        );
  check(`${theme}: ${label} opens`, shown, shown ? "" : "its tab or dialog is not on screen");
  if (label === "Settings") {
    for (const type of ["keyDown", "keyUp"]) {
      await cdp.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    }
    await sleep(500);
  }
}

/** One pass over every page in one colour theme, after a fresh load. */
async function walk(cdp, theme) {
  await cdp.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: theme }],
  });
  const loaded = cdp.once("Page.loadEventFired", 60_000);
  await cdp.send("Page.reload");
  await loaded;
  const ready = await waitFor(cdp, `Boolean(document.querySelector(${JSON.stringify(READY)}))`, 90_000);
  await sleep(5000);
  await screenshot(cdp, `${theme}-01-home`);
  const isDark = await evaluate(cdp, `document.documentElement.classList.contains("dark")`);
  check(`${theme}: the interface is on screen`, ready, ready ? "" : await bodyText(cdp));
  check(`${theme}: the theme follows the system`, isDark === (theme === "dark"));
  if (!ready) {
    return;
  }
  const pages = ["Sessions", "My Channel", "Discovery", "Generate", "Settings"];
  for (const [index, label] of pages.entries()) {
    await openPage(cdp, theme, index + 2, label);
  }
  const blocked = await evaluate(cdp, "window.__cspViolations ?? []");
  report.cspViolations.push(...blocked.map((violation) => ({ from: theme, ...violation })));
}

const bodyText = (cdp) =>
  evaluate(cdp, "document.body.innerText.slice(0, 300)").catch((error) => String(error));


async function main() {
  // Onboarding done and the theme left to the system, so the pages can be
  // opened and one run shows both themes.
  mkdirSync(appData, { recursive: true });
  writeFileSync(
    join(appData, "settings.json"),
    JSON.stringify({ onboarding_completed: true, app_theme: "system" })
  );

  const released = /setup/i.test(basename(exeArg));
  const exe = released ? install(resolve(exeArg)) : resolve(exeArg);
  console.log(`Starting ${exe}`);
  if (released) {
    await releaseWalk(exe);
    return;
  }
  const startedAt = Date.now();
  const app = start(exe);
  try {
    const target = await mainTarget(app);
    const cdp = await connect(target.webSocketDebuggerUrl);
    listen(cdp);
    for (const domain of ["Page", "Runtime", "Log", "Network"]) {
      await cdp.send(`${domain}.enable`);
    }
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `window.__cspViolations = [];
        document.addEventListener("securitypolicyviolation", (e) => {
          window.__cspViolations.push({ directive: e.violatedDirective, blocked: e.blockedURI, source: e.sourceFile, line: e.lineNumber });
        });`,
    });

    // The first load, before walk() reloads the page.
    const ready = await waitFor(cdp, `Boolean(document.querySelector(${JSON.stringify(READY)}))`, 90_000);
    measured("debug build: start to interface", ready ? `${Date.now() - startedAt} ms` : "not on screen");
    await sleep(10_000);
    measured("debug build: memory at Home", memoryUse(app.pid));

    await walk(cdp, "dark");
    await walk(cdp, "light");
    await access.fileChecks(cdp);
    await access.writeChecks(cdp);

    check(
      "nothing is blocked by the content security policy",
      report.cspViolations.length === 0,
      JSON.stringify(report.cspViolations).slice(0, 2000)
    );
    check("no script fails", report.exceptions.length === 0, report.exceptions.join(" | ").slice(0, 2000));
    cdp.close();
  } finally {
    spawnSync("taskkill", ["/PID", String(app.pid), "/T", "/F"]);
    writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
  }
}

try {
  await main();
} catch (error) {
  check("the launch proof ran to its end", false, String(error?.stack ?? error));
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
  try {
    console.log(readFileSync(join(out, "app-output.log"), "utf8").slice(-4000));
  } catch {
    // The app never started, so it wrote no output.
  }
}

if (report.consoleErrors.length > 0) {
  console.log(`Console errors (reported, not failed on):\n${report.consoleErrors.slice(0, 40).join("\n")}`);
}
const failed = report.checks.filter((entry) => !entry.ok);
console.log(`${report.checks.length - failed.length} of ${report.checks.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
