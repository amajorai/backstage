// Runs inside the app's window: measures frames, delays and openings there,
// with the window's own clock. run.mjs puts it in the page as it is.
(() => {
  const isShown = (el) => {
    const box = el?.getBoundingClientRect();
    return Boolean(box && box.width > 0 && box.height > 0);
  };
  const shown = (selector) => [...document.querySelectorAll(selector)].find(isShown) ?? null;
  /** Calls back once the frame that is being made has been painted. */
  const afterPaint = (callback) =>
    requestAnimationFrame(() => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => callback(performance.now());
      port2.postMessage(0);
    });

  const scratch = new OffscreenCanvas(8, 1);
  const pen = scratch.getContext("2d", { willReadFrequently: true });
  /** Colors of points on a canvas. Copied out first: reading a canvas itself makes it slow. */
  const colorsAt = (canvas, points) => {
    const box = canvas.getBoundingClientRect();
    const ratio = canvas.width / box.width;
    pen.clearRect(0, 0, 8, 1);
    for (const [i, { x, y }] of points.entries()) {
      pen.drawImage(canvas, Math.round(x * ratio), Math.round(y * ratio), 1, 1, i, 0, 1, 1);
    }
    const { data } = pen.getImageData(0, 0, points.length, 1);
    return points.map((_, i) => [...data.slice(i * 4, i * 4 + 3)]);
  };
  const isMagenta = ([r, g, b]) => r > 200 && g < 70 && b > 200;

  const stage = () => window.Konva?.stages.find((one) => isShown(one.container())) ?? null;
  const middle = (node) => {
    const box = node.getClientRect({ skipShadow: true, skipStroke: true });
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const selectedTab = () => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent ?? "";

  const ready = {
    "SP Heavy": () => {
      const canvas = shown(".konvajs-content canvas");
      const photos = Array.from({ length: 8 }, (_, i) => stage()?.findOne(`#sp-photo-${i}`));
      return Boolean(canvas && photos.every(Boolean) && colorsAt(canvas, photos.map(middle)).every(isMagenta));
    },
    "SP Light": () => Boolean(shown(".konvajs-content canvas") && stage()?.findOne("#sp-hello")),
    "SP Video": () => {
      const canvas = shown('canvas[aria-label="Video preview"]');
      return Boolean(canvas && canvas.parentElement.children.length === 1);
    },
    Home: () => Boolean(shown("[data-thumbnail-id]")),
  };

  const delays = { on: null, list: [] };
  const note = (event) => {
    if (delays.on !== event.type || (event.type === "pointermove" && !event.buttons)) return;
    const at = event.timeStamp;
    afterPaint((now) => delays.list.push(now - at));
  };
  for (const type of ["input", "pointermove"]) window.addEventListener(type, note, { capture: true, passive: true });

  const seeks = { from: null, list: [], count: 0 };
  window.addEventListener("pointermove", (event) => { if (event.buttons) seeks.from ??= event.timeStamp; }, { capture: true, passive: true });
  window.addEventListener("pointerdown", (event) => { seeks.from = event.timeStamp; }, { capture: true, passive: true });
  document.addEventListener("seeked", (event) => {
    if (event.target.tagName !== "VIDEO") return;
    seeks.count++;
    const { from } = seeks;
    seeks.from = null;
    if (from !== null) afterPaint((now) => seeks.list.push(now - from));
  }, true);

  let frames = null;
  window.__speed = {
    isShown,
    shown,
    ready: (name) => ready[name](),
    /** Where a layer, or the handle at the bottom right of the selection, is in the window. */
    place(id) {
      const one = stage();
      const box = one.container().getBoundingClientRect();
      const at = id === "handle" ? one.findOne("Transformer").findOne(".bottom-right").getAbsolutePosition() : middle(one.findOne(`#${id}`));
      return { x: box.x + at.x, y: box.y + at.y };
    },
    /** Times from the next click to the tab on screen, and to all of it. */
    watchOpen(name) {
      window.__opened = new Promise((done) => {
        window.addEventListener("click", ({ timeStamp }) => {
          let first = null;
          const look = () => {
            if (first === null && (name === "Home" ? !/SP /.test(selectedTab()) : selectedTab().includes(name))) {
              first = 0;
              afterPaint((now) => { first = now - timeStamp; });
            }
            if (first !== null && ready[name]()) afterPaint((now) => done({ first: first || now - timeStamp, all: now - timeStamp }));
            else if (performance.now() - timeStamp > 60_000) done({ first, all: null });
            else requestAnimationFrame(look);
          };
          look();
        }, { capture: true, once: true });
      });
    },
    framesStart() {
      const times = [];
      frames = { times, on: true };
      const own = frames;
      const step = (now) => { times.push(now); if (own.on) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    },
    framesStop() {
      frames.on = false;
      const { times } = frames;
      const gaps = times.slice(1).map((time, i) => time - times[i]).sort((a, b) => a - b);
      const span = times.at(-1) - times[0];
      return { frames: gaps.length, fps: (gaps.length * 1000) / span, p95: gaps[Math.floor(gaps.length * 0.95)], worst: gaps.at(-1) };
    },
    delaysStart(type) { delays.on = type; delays.list = []; },
    delaysStop() { delays.on = null; return delays.list; },
    seeksStart() { Object.assign(seeks, { from: null, list: [], count: 0 }); },
    seeksStop: () => ({ list: seeks.list, count: seeks.count }),
    video() {
      const videos = [...document.querySelectorAll("video")].filter((one) => one.readyState > 1);
      const sum = (key) => videos.reduce((all, one) => all + one.getVideoPlaybackQuality()[key], 0);
      return { all: sum("totalVideoFrames"), dropped: sum("droppedVideoFrames") };
    },
    /** Jumps to a place in the library and waits for every picture in view. */
    async jump(share) {
      const scroller = shown("[data-virtuoso-scroller]");
      const from = performance.now();
      scroller.scrollTop = scroller.scrollHeight * share;
      const view = scroller.getBoundingClientRect();
      for (;;) {
        await new Promise((done) => requestAnimationFrame(done));
        const cards = [...document.querySelectorAll("[data-thumbnail-id]")].filter((card) => {
          const box = card.getBoundingClientRect();
          return box.bottom > view.top && box.top < view.bottom;
        });
        const isIn = (card) => { const image = card.querySelector("img"); return Boolean(image?.complete && image.naturalWidth > 0); };
        const spent = performance.now() - from;
        if (spent > 32 && cards.length > 0 && cards.every(isIn)) return spent;
        if (spent > 30_000) return null;
      }
    },
    /** From the next letter in the search field to its only result. */
    watchSearch(id) {
      window.__found = new Promise((done) => {
        window.addEventListener("input", ({ timeStamp }) => {
          const look = () => {
            const cards = document.querySelectorAll("[data-thumbnail-id]");
            if (cards.length === 1 && cards[0].dataset.thumbnailId === id) afterPaint((now) => done(now - timeStamp));
            else if (performance.now() - timeStamp > 20_000) done(null);
            else requestAnimationFrame(look);
          };
          look();
        }, { capture: true, once: true });
      });
    },
  };
})();
