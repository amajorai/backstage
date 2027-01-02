// What is measured, in the order a pass runs it. Every scenario returns the
// numbers of some rows of report.mjs.
import { sleep } from "./app.mjs";

const CYCLES = 30;
const middleOf = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? null;
const slowest = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length * 0.95)] ?? null;

const CARD = { "SP Heavy": '[data-thumbnail-id="sp-heavy"]', "SP Light": '[data-thumbnail-id="sp-light"]', "SP Video": '[data-recording-id="sp-video"]' };
const chip = (name) => (name === "Home" ? '[role="tab"]' : `[role="tab"][title="${name}"]`);

/** Clicks and waits for the tab: { first, all } in ms. */
async function open(app, name, selector) {
  await app.until(`__speed.shown(${JSON.stringify(selector)})`, 20_000, selector);
  const at = await app.middle(selector);
  await app.mouse("mouseMoved", at);
  await sleep(300);
  await app.run(`void __speed.watchOpen(${JSON.stringify(name)})`);
  await app.click(at);
  const times = await app.run("window.__opened");
  if (times.all === null) throw new Error(`${name} did not open`);
  await sleep(1000);
  return times;
}
const fromLibrary = (app, name) => open(app, name, CARD[name]);
const toTab = (app, name) => open(app, name, chip(name));
async function closeTab(app, name) {
  const at = await app.middle(`[aria-label="Close ${name}"]`);
  await app.click(at);
  await app.until(`!document.querySelector('${chip(name)}')`, 10_000, `closing ${name}`);
}

async function library(app) {
  const list = await app.middle("[data-virtuoso-scroller]");
  await app.mouse("mouseMoved", list);
  const scroll = await app.frames(() => app.stream(6000, () => app.mouse("mouseWheel", list, { deltaX: 0, deltaY: 100 })));
  const jumps = [];
  for (const share of [0.3, 0.6, 0.9, 0.45, 0.75]) {
    jumps.push(await app.run(`__speed.jump(${share})`));
    await sleep(300);
  }
  await app.picture("library");
  const memory = await app.memory();
  await app.run("void __speed.jump(0)");
  return { "library.fps": scroll.fps, "library.work": scroll.work, "library.jump": middleOf(jumps), "library.memory": memory };
}

async function search(app) {
  await app.click(await app.middle('input[placeholder="Search projects"]'));
  await app.run('__speed.delaysStart("input")');
  const words = "Library item 1234";
  for (const letter of words.slice(0, -1)) {
    await app.type(letter);
    await sleep(150);
  }
  await sleep(1000);
  await app.run('void __speed.watchSearch("sp-1234")');
  await app.type(words.at(-1));
  const found = await app.run("window.__found");
  const letters = await app.run("__speed.delaysStop()");
  await app.picture("search");
  await app.key("a", "KeyA", 65, 2);
  await app.key("Backspace", "Backspace", 8);
  await app.until('document.querySelectorAll("[data-thumbnail-id]").length > 1', 10_000, "the whole library");
  return { "search.found": found, "search.letter": slowest(letters) };
}

async function opening(app) {
  const first = await fromLibrary(app, "SP Heavy");
  await app.picture("design");
  await toTab(app, "Home");
  await closeTab(app, "SP Heavy");
  const again = await fromLibrary(app, "SP Heavy");
  await toTab(app, "Home");
  const light = await fromLibrary(app, "SP Light");
  await toTab(app, "Home");
  const video = await fromLibrary(app, "SP Video");
  await app.picture("video");
  const switches = [];
  for (const name of ["SP Heavy", "SP Light", "SP Heavy", "SP Video", "SP Heavy", "Home", "SP Heavy"]) switches.push(await toTab(app, name));
  return {
    "open.seen": first.first, "open.first": first.all, "open.again": again.all, "open.light": light.all, "open.video": video.all,
    "switch.seen": slowest(switches.map(({ first: seen }) => seen)), "switch.all": slowest(switches.map(({ all }) => all)),
  };
}

const swing = (at, n, reach = 90) => ({ x: at.x + Math.sin(n / 12) * reach, y: at.y + Math.sin(n / 9) * reach * 0.5 });

async function pull(app, at, reach, button = "left") {
  await app.press(at, 1, button);
  const seen = await app.frames(() => app.stream(4000, (n) => app.mouse("mouseMoved", swing(at, n, reach), { button, buttons: button === "left" ? 1 : 4 })));
  await app.mouse("mouseMoved", at, { button, buttons: button === "left" ? 1 : 4 });
  await app.release(at, 1, button);
  await sleep(700);
  return seen;
}

async function canvas(app) {
  const photo = await app.run('__speed.place("sp-photo-1")');
  await app.click(photo);
  await sleep(700);
  const drag = await pull(app, photo, 90);
  await app.picture("design-selected");
  const resize = await pull(app, await app.run('__speed.place("handle")'), 60);
  const center = await app.run('__speed.place("sp-shape-34")');
  await app.mouse("mouseMoved", center);
  const zoom = await app.frames(() => app.stream(4000, (n) => app.mouse("mouseWheel", center, { deltaX: 0, deltaY: n % 60 < 30 ? -40 : 40, modifiers: 2 })));
  const pan = await pull(app, center, 150, "middle");
  return Object.fromEntries(Object.entries({ drag, resize, zoom, pan }).flatMap(([name, { fps, work }]) => [[`${name}.fps`, fps], [`${name}.work`, work]]));
}

async function typing(app) {
  const photo = await app.run('__speed.place("sp-photo-2")');
  await app.click(photo);
  await sleep(700);
  const slider = await app.run(`(() => { const named = [...document.querySelectorAll('[aria-label="Opacity"]')];
    const found = named.map((el) => el.closest('[data-slot="slider"]') ?? el).find(__speed.isShown); if (!found) return null;
    const box = found.getBoundingClientRect(); return { x: box.x, y: box.y + box.height / 2, width: box.width }; })()`);
  if (!slider) throw new Error("no opacity slider");
  const point = (n) => ({ x: slider.x + slider.width * (0.55 + 0.35 * Math.sin(n / 15)), y: slider.y });
  await app.mouse("mouseMoved", point(0));
  await app.press(point(0));
  await app.run('__speed.delaysStart("pointermove")');
  await app.stream(4000, (n) => app.mouse("mouseMoved", point(n), { button: "left", buttons: 1 }));
  const moved = await app.run("__speed.delaysStop()");
  await app.release(point(0));
  await sleep(700);

  await app.click(await app.run('__speed.place("sp-typed")'), 2);
  await app.until(`__speed.shown('textarea[aria-label="Text"]')`, 5000, "the text field on the canvas");
  await app.run('__speed.delaysStart("input")');
  for (const letter of "The quick brown fox jumps over") {
    await app.type(letter);
    await sleep(60);
  }
  const typed = await app.run("__speed.delaysStop()");
  await app.picture("design-typing");
  await app.key("Escape", "Escape", 27);
  if (!(moved.length && typed.length)) throw new Error(`${moved.length} slider moves and ${typed.length} letters were seen`);
  return { "slider.delay": slowest(moved), "type.delay": slowest(typed) };
}

async function playback(app) {
  await toTab(app, "SP Video");
  await app.click(await app.middle('[aria-label="Play"]'));
  await sleep(1500);
  const before = await app.run("__speed.video()");
  const seen = await app.frames(() => sleep(20_000));
  const after = await app.run("__speed.video()");
  await app.picture("video-playing");
  await app.click(await app.middle('[aria-label="Pause"]'));
  const all = after.all - before.all;
  if (all < 20) throw new Error(`only ${all} video frames in 20 s`);
  return { "play.dropped": (100 * (after.dropped - before.dropped)) / all, "play.fps": seen.fps, "play.work": seen.work };
}

async function scrubbing(app) {
  const ruler = await app.middle('[role="slider"][aria-label="Playhead position"]');
  const right = Math.min(ruler.left + ruler.width, 1700);
  const at = (share) => ({ x: ruler.left + 30 + (right - ruler.left - 60) * share, y: ruler.y });
  await app.mouse("mouseMoved", at(0.05));
  await app.press(at(0.05));
  await sleep(1000);
  await app.run("__speed.seeksStart()");
  for (let n = 0; n < 24; n++) {
    await app.mouse("mouseMoved", at(((n * 37) % 100) / 100), { button: "left", buttons: 1 });
    await sleep(400);
  }
  const single = await app.run("__speed.seeksStop()");
  await app.run("__speed.seeksStart()");
  const seen = await app.frames(() => app.stream(5000, (n) => app.mouse("mouseMoved", at(0.5 + 0.45 * Math.sin(n / 40)), { button: "left", buttons: 1 })));
  const fast = await app.run("__speed.seeksStop()");
  await app.release(at(0.5));
  if (single.list.length < 12) throw new Error(`only ${single.list.length} of 24 moves showed a new picture`);
  return { "scrub.delay": middleOf(single.list), "scrub.pictures": fast.count / 5, "scrub.fps": seen.fps };
}

async function idle(app) {
  await sleep(3000);
  const home = app.processor(12);
  await toTab(app, "SP Heavy");
  await sleep(3000);
  const design = app.processor(12);
  app.window("minimized");
  await sleep(5000);
  const hidden = app.processor(12);
  app.window("maximized");
  await sleep(2000);
  return { "idle.library": home, "idle.design": design, "idle.hidden": hidden };
}

/** Opens and closes projects, as somebody does in an hour of work. */
async function memory(app) {
  const names = ["SP Heavy", "SP Video", "SP Light"];
  const round = async (times) => {
    for (let n = 0; n < times; n++) {
      const name = names[n % 3];
      await fromLibrary(app, name);
      await toTab(app, "Home");
      await closeTab(app, name);
    }
    return app.memory();
  };
  const near = await round(3);
  const after = await round(CYCLES);
  return { "memory.start": near, "memory.growth": after - near };
}

const toLibrary = (action) => async (app) => {
  await toTab(app, "Home");
  return action(app);
};

/** Each list runs in its own start of the app. */
export const PASSES = [
  { library, search, opening, canvas, typing, playback, scrubbing, idle: toLibrary(idle) },
  { memory },
];
