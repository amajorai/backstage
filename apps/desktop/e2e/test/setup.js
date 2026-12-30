import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Builder, By, Capabilities, until } from "selenium-webdriver";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

// Path to the Tauri application binary (debug build)
const application = path.resolve(
  __dirname,
  "..",
  "..",
  "src-tauri",
  "target",
  "debug",
  "backstage.exe"
);

// tauri-driver listens here; every spec file starts its own copy
const DRIVER_PORT = 4444;
// tauri-driver starts msedgedriver on this port (its default)
const NATIVE_DRIVER_PORT = 4445;

// WebDriver instance
let driver = null;

// tauri-driver process
let tauriDriver = null;
let exitingCleanly = false;

/**
 * Build the Tauri app in debug mode (if not already built)
 */
export function buildApp() {
  // CI builds the binary once in its own step. Without this, every spec file
  // rebuilt the app (four builds of about three minutes each per run).
  if (process.env.E2E_SKIP_BUILD === "1" && fs.existsSync(application)) {
    console.log(`Using the existing build at ${application}`);
    return;
  }
  console.log("Building Tauri app in debug mode...");
  const result = spawnSync(
    "bun",
    ["run", "tauri", "build", "--debug", "--no-bundle"],
    {
      cwd: path.resolve(__dirname, "../.."),
      stdio: "inherit",
      shell: true,
    }
  );

  if (result.status !== 0) {
    throw new Error(`Failed to build Tauri app. Exit code: ${result.status}`);
  }
  console.log("Build complete.");
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** True when something accepts connections on the port. */
function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect(port, "127.0.0.1");
    const done = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
    socket.setTimeout(1000, () => done(false));
  });
}

/** Wait until the port is open (want true) or free (want false). */
async function waitForPort(port, want, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if ((await portOpen(port)) === want) {
      return true;
    }
    await sleep(250);
  }
  return false;
}

/**
 * Start the tauri-driver process
 */
export async function startTauriDriver() {
  // The tauri-driver of the spec before may still hold the port for a moment
  // after it was stopped; a new one then fails with "can not listen to
  // address: 127.0.0.1:4444" and the spec cannot connect (13 Dec).
  // The same goes for its msedgedriver on 4445 (25 Dec).
  for (const port of [DRIVER_PORT, NATIVE_DRIVER_PORT]) {
    if (!(await waitForPort(port, false, 15_000))) {
      console.error(`Port ${port} is still in use; starting anyway.`);
    }
  }
  console.log("Starting tauri-driver...");

  const tauriDriverPath = path.resolve(
    os.homedir(),
    ".cargo",
    "bin",
    "tauri-driver.exe"
  );
  // msedgedriver.exe is in global cargo bin directory (reusable across projects)
  const msEdgeDriverPath = path.resolve(
    os.homedir(),
    ".cargo",
    "bin",
    "msedgedriver.exe"
  );

  tauriDriver = spawn(tauriDriverPath, ["--native-driver", msEdgeDriverPath], {
    stdio: [null, process.stdout, process.stderr],
  });

  tauriDriver.on("error", (error) => {
    console.error("tauri-driver error:", error);
    if (!exitingCleanly) {
      process.exit(1);
    }
  });

  tauriDriver.on("exit", (code) => {
    if (!exitingCleanly) {
      console.error("tauri-driver exited unexpectedly with code:", code);
      process.exit(1);
    }
  });

  // Wait until tauri-driver answers instead of a fixed pause
  if (!(await waitForPort(DRIVER_PORT, true, 20_000))) {
    console.error(`tauri-driver did not open port ${DRIVER_PORT} in 20 s.`);
  }
}

/**
 * Create and connect the Selenium WebDriver
 */
export async function createDriver() {
  console.log("Connecting WebDriver to Tauri app...");

  const capabilities = new Capabilities();
  capabilities.set("tauri:options", { application });
  capabilities.setBrowserName("wry");

  driver = await new Builder()
    .withCapabilities(capabilities)
    .usingServer("http://127.0.0.1:4444/")
    .build();

  console.log("WebDriver connected.");
  return driver;
}

/**
 * Get the current WebDriver instance
 */
export function getDriver() {
  return driver;
}

/**
 * Clean up: close the driver and kill tauri-driver
 */
export async function cleanup() {
  exitingCleanly = true;

  if (driver) {
    try {
      await driver.quit();
      console.log("WebDriver closed.");
    } catch (error) {
      console.error("Error closing WebDriver:", error.message);
    }
    driver = null;
  }

  if (tauriDriver) {
    const proc = tauriDriver;
    tauriDriver = null;
    const exited =
      proc.exitCode === null && proc.signalCode === null
        ? new Promise((resolve) => proc.once("exit", resolve))
        : Promise.resolve();
    // proc.kill() ends only tauri-driver and can leave its msedgedriver running
    // on port 4445, so end the whole process tree
    const killed = spawnSync(
      "taskkill",
      ["/PID", String(proc.pid), "/T", "/F"],
      { stdio: "ignore" }
    );
    if (killed.status !== 0) {
      proc.kill();
    }
    // Let them exit and free their ports before the next spec starts its own
    await Promise.race([exited, sleep(10_000)]);
    await waitForPort(DRIVER_PORT, false, 10_000);
    await waitForPort(NATIVE_DRIVER_PORT, false, 10_000);
    console.log("tauri-driver stopped.");
  }
}

/**
 * Click through the first-run onboarding so tests reach the gallery.
 * The app shows a multi-step onboarding on a fresh profile; completing it once
 * persists `onboardingCompleted`, so this no-ops on subsequent app launches.
 */
export async function dismissOnboarding() {
  // Wait for either the onboarding controls or the gallery to render.
  try {
    await driver.wait(
      until.elementLocated(
        By.xpath(
          "//button[contains(normalize-space(.), 'Next')] | //button[contains(normalize-space(.), 'Get Started')] | //header"
        )
      ),
      20_000
    );
  } catch {
    return;
  }

  // Advance through the steps (Next x N), then finish on the last step.
  for (let i = 0; i < 25; i++) {
    const nextButtons = await driver.findElements(
      By.xpath("//button[contains(normalize-space(.), 'Next')]")
    );
    if (nextButtons.length === 0) {
      break;
    }
    try {
      await nextButtons[0].click();
    } catch {
      break;
    }
    await driver.sleep(350);
  }

  const startButtons = await driver.findElements(
    By.xpath("//button[contains(normalize-space(.), 'Get Started')]")
  );
  if (startButtons.length > 0) {
    try {
      await startButtons[0].click();
      await driver.sleep(800);
    } catch {
      // Already past onboarding; ignore.
    }
  }
}

const WAIT_MS = 15_000;

// While something still moves or is redrawn, WebDriver refuses the click or
// loses the element. Then the page is not ready yet; any other error is real.
const NOT_READY = new Set([
  "ElementClickInterceptedError",
  "ElementNotInteractableError",
  "StaleElementReferenceError",
]);

async function ignoreNotReady(action) {
  try {
    return await action();
  } catch (error) {
    if (NOT_READY.has(error.name)) {
      return false;
    }
    throw error;
  }
}

async function firstVisible(locator) {
  for (const element of await driver.findElements(locator)) {
    if (await ignoreNotReady(() => element.isDisplayed())) {
      return element;
    }
  }
  return null;
}

/** Waits until something that matches is on screen, and returns it. */
export function waitVisible(locator) {
  return driver.wait(
    () => firstVisible(locator),
    WAIT_MS,
    `Nothing on screen matches ${locator}`
  );
}

/** Waits until nothing that matches is on screen. */
export function waitGone(locator) {
  return driver.wait(
    async () => (await firstVisible(locator)) === null,
    WAIT_MS,
    `Still on screen: ${locator}`
  );
}

// A failed test leaves a picture of the window, when E2E_PICTURES names a
// folder for it: the message alone does not say what was in the way.
const PICTURES = process.env.E2E_PICTURES;
const NOT_A_NAME = /[^a-z0-9]+/gi;

afterEach(async function () {
  const test = this.currentTest;
  if (!(PICTURES && driver && test?.state === "failed")) {
    return;
  }
  const name = test.fullTitle().replace(NOT_A_NAME, "-");
  const file = path.join(PICTURES, `${Date.now()}-${name}.png`);
  fs.writeFileSync(file, await driver.takeScreenshot(), "base64");
});

/** Clicks what matches as soon as it can be clicked. */
export function clickOn(locator) {
  return driver.wait(
    async () => {
      const element = await firstVisible(locator);
      return (
        element !== null &&
        (await ignoreNotReady(async () => {
          await element.click();
          return true;
        }))
      );
    },
    WAIT_MS,
    `Could not click ${locator}`
  );
}

/** A button by its accessible name. */
export const buttonLabelled = (label) =>
  By.css(`button[aria-label="${label}"]`);

/** A button by its whole text. */
export const buttonWithText = (text) =>
  By.xpath(`//button[normalize-space(.)='${text}']`);

/** An entry of an open menu by its whole text. */
export const menuEntry = (text) =>
  By.xpath(`//*[@role='menuitem'][normalize-space(.)='${text}']`);

/** A tab of the strip at the top by its name. */
export const tabNamed = (name) => By.css(`[role="tab"][title="${name}"]`);

/** Any project in the gallery. */
export const PROJECT_CARD = By.css("[data-thumbnail-id]");

/** The name of the project that createProject makes: the first preset's. */
export const PROJECT_NAME = "YouTube Thumbnail";

/** Makes an image project with the dialog's first preset; it opens in a tab. */
export async function createProject() {
  await clickOn(buttonLabelled("Add"));
  await clickOn(menuEntry("New Project"));
  await clickOn(buttonWithText("Create Image"));
  await waitVisible(tabNamed(PROJECT_NAME));
}

/** Closes the project's tab, so the next start opens on the gallery again. */
export async function closeProject() {
  await clickOn(buttonLabelled(`Close ${PROJECT_NAME}`));
  await waitGone(tabNamed(PROJECT_NAME));
  await clickOn(tabNamed("Home"));
  await waitVisible(PROJECT_CARD);
}

/**
 * Initialize everything for testing
 */
export async function initialize() {
  buildApp();
  await startTauriDriver();
  await createDriver();
  await dismissOnboarding();
}

// Handle process shutdown gracefully
function setupShutdownHandlers() {
  const shutdownHandler = async () => {
    await cleanup();
    process.exit();
  };

  process.on("SIGINT", shutdownHandler);
  process.on("SIGTERM", shutdownHandler);
  process.on("SIGHUP", shutdownHandler);
}

setupShutdownHandlers();
