/**
 * Runs before every test file (`preload` in bunfig.toml). Almost every store
 * imports the app settings and the gallery, which read the OS colour scheme
 * and `localStorage` while they load. Without them, the first test file that
 * did so failed and took others with it, and which file comes first differs
 * from run to run. The storage keeps nothing: a test that needs one installs
 * the fake browser.
 */
import { systemColorScheme } from "@/test-support/fake-browser";

Object.assign(globalThis, {
  localStorage: {
    getItem: () => null,
    removeItem: () => undefined,
    setItem: () => undefined,
  },
  window: { matchMedia: () => systemColorScheme },
});
