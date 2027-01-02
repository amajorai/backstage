// The app under measurement: starts it with a DevTools port, drives its
// window with real mouse and key events, and reads processor and memory use.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { connect, evaluate, waitFor } from "../launch-proof/cdp.mjs";

const PORT = 9333;
const SWITCHES = `--remote-debugging-port=${PORT} --remote-allow-origins=*`;
const PAGE = /^https?:\/\/tauri\.localhost\/?(index\.html)?$/;
const FRAME_MS = 1000 / 60;

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export function powershell(command) {
  const { stdout, stderr } = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", command], { encoding: "utf8" });
  return `${stdout ?? ""}${stderr ?? ""}`.trim();
}

/** Lists the app's process and every process under it in $tree. */
const TREE = (pid) =>
  `function Get-Tree { $all = Get-CimInstance Win32_Process; $ids = @(${pid});
     do { $before = $ids.Count; $ids = @($all | Where-Object { $ids -contains $_.ProcessId -or $ids -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId }) } while ($ids.Count -gt $before);
     $all | Where-Object { $ids -contains $_.ProcessId } }`;

async function pageTarget(child) {
  for (let second = 0; second < 120; second++) {
    if (child.exitCode !== null) throw new Error(`the app ended during startup with code ${child.exitCode}`);
    const targets = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((answer) => answer.json()).catch(() => []);
    const page = targets.find(({ type, url }) => type === "page" && PAGE.test(url));
    if (page) return page.webSocketDebuggerUrl;
    await sleep(1000);
  }
  throw new Error("the app's window did not answer on its DevTools port");
}

export async function startApp(exe, out) {
  // WebView2 reads its switches from here too, by the app's file name.
  spawnSync("reg", ["add", "HKCU\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments", "/v", basename(exe), "/t", "REG_SZ", "/d", SWITCHES, "/f"]);
  const child = spawn(exe, [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: SWITCHES }, stdio: "ignore" });
  const cdp = await connect(await pageTarget(child));
  const run = (expression) => evaluate(cdp, expression);
  const until = async (expression, ms, what) => {
    if (!(await waitFor(cdp, expression, ms))) throw new Error(`${what} did not come within ${ms / 1000} s`);
  };
  await cdp.send("Performance.enable");
  await until(`document.querySelector('[aria-label="Open a new tab"]')`, 90_000, "the window");
  await run(readFileSync(new URL("./page.js", import.meta.url), "utf8"));

  const mouse = (type, { x, y }, more = {}) => cdp.send("Input.dispatchMouseEvent", { type, x, y, ...more });
  const press = (at, count = 1, button = "left") => mouse("mousePressed", at, { button, buttons: button === "left" ? 1 : 4, clickCount: count });
  const release = (at, count = 1, button = "left") => mouse("mouseReleased", at, { button, buttons: 0, clickCount: count });

  const app = {
    run,
    until,
    mouse,
    press,
    release,
    /** The middle of the first element on screen that matches. */
    async middle(selector) {
      const at = await run(`(() => { const el = __speed.shown(${JSON.stringify(selector)}); if (!el) return null;
        const box = el.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2, left: box.x, top: box.y, width: box.width, height: box.height }; })()`);
      if (!at) throw new Error(`nothing on screen matches ${selector}`);
      return at;
    },
    async click(at, count = 1) {
      await mouse("mouseMoved", at);
      for (let n = 1; n <= count; n++) {
        await press(at, n);
        await release(at, n);
      }
    },
    type: (text) => cdp.send("Input.insertText", { text }),
    async key(key, code, number, modifiers = 0) {
      for (const type of ["rawKeyDown", "keyUp"]) await cdp.send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: number, modifiers });
    },
    /** Sends one event per 60th of a second, on time even when the app is late. */
    async stream(ms, event) {
      const from = performance.now();
      const sent = [];
      for (let n = 0; n * FRAME_MS < ms; n++) {
        while (performance.now() - from < n * FRAME_MS) await sleep(1);
        sent.push(event(n));
      }
      await Promise.all(sent);
    },
    /** Frames per second and the work of the window's thread per frame meanwhile. */
    async frames(action) {
      const spent = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map(({ name, value }) => [name, value])).TaskDuration;
      const before = await spent();
      await run("__speed.framesStart()");
      await action();
      const seen = await run("__speed.framesStop()");
      return { ...seen, work: (((await spent()) - before) * 1000) / seen.frames };
    },
    /** Processor time of the whole app for some seconds, in percent of one core. */
    processor: (seconds) =>
      Number(
        powershell(`${TREE(child.pid)}; function Get-Spent { (Get-Tree | ForEach-Object { $_.KernelModeTime + $_.UserModeTime } | Measure-Object -Sum).Sum / 1e7 }
          $clock = [Diagnostics.Stopwatch]::StartNew(); $from = Get-Spent; $start = $clock.Elapsed.TotalSeconds; Start-Sleep ${seconds}; $to = Get-Spent;
          [string]::Format([cultureinfo]::InvariantCulture, '{0:0.00}', 100 * ($to - $from) / ($clock.Elapsed.TotalSeconds - $start))`)
      ),
    /** Private memory of the whole app after a clean-up, in MB. */
    async memory() {
      for (let n = 0; n < 2; n++) await cdp.send("HeapProfiler.collectGarbage");
      await sleep(3000);
      return Number(powershell(`${TREE(child.pid)}; [math]::Round((Get-Tree | Measure-Object PrivatePageCount -Sum).Sum / 1MB)`));
    },
    window(state) {
      const number = { maximized: 3, minimized: 6 }[state];
      powershell(`Add-Type -Name Win -Namespace Own -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int state);';
        [Own.Win]::ShowWindow((Get-Process -Id ${child.pid}).MainWindowHandle, ${number})`);
    },
    async picture(name) {
      mkdirSync(out, { recursive: true });
      const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 80 });
      writeFileSync(join(out, `${name}.jpg`), Buffer.from(data, "base64"));
    },
    async stop() {
      cdp.close();
      spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"]);
      await sleep(3000);
    },
  };
  return app;
}
