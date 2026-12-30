import { expect } from "chai";
import { By } from "selenium-webdriver";
import {
  cleanup,
  closeProject,
  createProject,
  initialize,
  waitVisible,
} from "./setup.js";

describe("Editor Page", function () {
  this.timeout(180_000);

  before(async () => {
    await initialize();
  });

  after(async () => {
    await cleanup();
  });

  it("should open a new project on a canvas", async () => {
    await createProject();

    // The page is drawn by Konva on canvas elements
    const canvas = await waitVisible(By.css(".konvajs-content canvas"));
    const { width, height } = await canvas.getRect();
    expect(width).to.be.greaterThan(0);
    expect(height).to.be.greaterThan(0);
  });

  it("should keep the project in the gallery after its tab is closed", async () => {
    // closeProject waits for the project's card in the gallery
    await closeProject();
  });
});
