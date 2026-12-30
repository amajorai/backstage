import { expect } from "chai";
import { By, until } from "selenium-webdriver";
import {
  cleanup,
  getDriver,
  initialize,
  menuEntry,
  waitGone,
  waitVisible,
} from "./setup.js";

const ESCAPE = "\uE00C";

describe("Gallery Page", function () {
  // Set timeout to 3 minutes (build + test time)
  this.timeout(180_000);

  before(async () => {
    await initialize();
  });

  after(async () => {
    await cleanup();
  });

  it("should display the title bar", async () => {
    const driver = getDriver();
    // The TitleBar component should be visible
    // Look for the data-tauri-drag-region attribute which is on the title bar
    const titleBar = await driver.wait(
      until.elementLocated(By.css("[data-tauri-drag-region]")),
      10_000
    );
    expect(titleBar).to.exist;
  });

  it("should display the gallery container", async () => {
    const driver = getDriver();
    // The Gallery component renders a virtualized grid
    // Look for the main content area
    const gallery = await driver.wait(
      until.elementLocated(By.css(".flex.h-screen")),
      10_000
    );
    expect(gallery).to.exist;
  });

  it("should display the bottom toolbar", async () => {
    const driver = getDriver();
    // The BottomToolbar should be visible at the bottom of the gallery page
    // It is rendered as a header element
    const toolbar = await driver.wait(
      until.elementLocated(By.css("header")),
      10_000
    );
    expect(toolbar).to.exist;
  });

  it("should have view mode toggle buttons and switch modes", async () => {
    const driver = getDriver();
    // Buttons are identified by title in view-mode-buttons.tsx: "3 columns", "4 columns", etc.
    const mode3Btn = await driver.findElement(
      By.css('button[title="3 columns"]')
    );
    const mode4Btn = await driver.findElement(
      By.css('button[title="4 columns"]')
    );

    expect(mode3Btn).to.exist;
    expect(mode4Btn).to.exist;

    // The grid only renders when projects exist, so verify the toggle via the
    // pressed state of the buttons.
    await mode3Btn.click();
    await waitVisible(By.css('button[title="3 columns"][aria-pressed="true"]'));
    await waitVisible(
      By.css('button[title="4 columns"][aria-pressed="false"]')
    );

    await mode4Btn.click();
    await waitVisible(By.css('button[title="4 columns"][aria-pressed="true"]'));
    await waitVisible(
      By.css('button[title="3 columns"][aria-pressed="false"]')
    );
  });

  it("should allow typing in the search bar", async () => {
    const driver = getDriver();
    const searchInput = await driver.findElement(
      By.css('input[placeholder="Search projects"]')
    );
    await searchInput.sendKeys("Test Search");
    const value = await searchInput.getAttribute("value");
    expect(value).to.equal("Test Search");

    // Clear it for future tests
    await searchInput.clear();
  });

  it("should open context menu on right click", async () => {
    const driver = getDriver();
    const gridContainer = await driver.findElement(By.css(".flex.h-screen"));

    // Right click on the grid background
    await driver.actions().contextClick(gridContainer).perform();

    // Entries of the menu itself: the page has a "New Project" of its own
    await waitVisible(menuEntry("New Project"));
    await waitVisible(menuEntry("Extract Video Frames"));

    await driver.actions().sendKeys(ESCAPE).perform();
    await waitGone(menuEntry("New Project"));
  });
});
