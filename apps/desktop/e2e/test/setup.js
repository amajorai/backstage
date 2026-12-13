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

/** True when something accepts connections on the tauri-driver port. */
function portOpen() {
  return new Promise((resolve) => {
    const socket = net.connect(DRIVER_PORT, "127.0.0.1");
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
async function waitForPort(want, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if ((await portOpen()) === want) {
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
  if (!(await waitForPort(false, 15_000))) {
    console.error(`Port ${DRIVER_PORT} is still in use; starting anyway.`);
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
  if (!(await waitForPort(true, 20_000))) {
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
    proc.kill();
    // Let it exit and free its port before the next spec starts its own
    await Promise.race([exited, sleep(10_000)]);
    await waitForPort(false, 10_000);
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
