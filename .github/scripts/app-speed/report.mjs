// The rows of the table, their targets (issue #354) and what counts as a
// step back.

/** better: which way is better. slack: a difference below it is noise. */
const row = (key, name, unit, target, slack, better = "less") => ({ key, name, unit, target, slack, better });

export const ROWS = [
  row("open.seen", "Open a design with 100 layers: something on screen", "ms", 100, 60),
  row("open.first", "Open it: all of it", "ms", 300, 150),
  row("open.again", "Open it again", "ms", 300, 150),
  row("open.light", "Open a small design", "ms", 300, 100),
  row("open.video", "Open a 10 minute 1440p recording", "ms", 300, 200),
  row("switch.seen", "Switch tabs: something on screen (slowest)", "ms", 100, 60),
  row("switch.all", "Switch tabs: all of it (slowest)", "ms", 300, 100),
  row("drag.fps", "Drag a layer", "fps", 58, 6, "more"),
  row("drag.work", "Drag a layer: work per frame", "ms", 16, 5),
  row("resize.fps", "Resize a layer", "fps", 58, 6, "more"),
  row("resize.work", "Resize a layer: work per frame", "ms", 16, 5),
  row("zoom.fps", "Zoom the canvas", "fps", 58, 6, "more"),
  row("zoom.work", "Zoom: work per frame", "ms", 16, 5),
  row("pan.fps", "Pan the canvas", "fps", 58, 6, "more"),
  row("pan.work", "Pan: work per frame", "ms", 16, 5),
  row("type.delay", "Type a text: letter to screen (slowest 5 %)", "ms", 50, 20),
  row("slider.delay", "Move a slider: move to screen (slowest 5 %)", "ms", 50, 20),
  row("play.dropped", "Play the recording: dropped video frames", "%", 1, 5),
  row("play.fps", "Play the recording: window", "fps", 58, 6, "more"),
  row("play.work", "Play the recording: work per frame", "ms", 16, 5),
  row("scrub.delay", "Scrub: move to new picture", "ms", 50, 30),
  row("scrub.pictures", "Scrub fast: new pictures", "per s", null, 4, "more"),
  row("scrub.fps", "Scrub fast: window", "fps", 58, 6, "more"),
  row("library.fps", "Scroll 2,000 library items", "fps", 58, 6, "more"),
  row("library.work", "Scroll the library: work per frame", "ms", 16, 5),
  row("library.jump", "Jump in the library: all pictures in view", "ms", 300, 150),
  row("library.memory", "Memory after scrolling the library", "MB", null, 150),
  row("search.found", "Search 2,000 items: last letter to result", "ms", 100, 50),
  row("search.letter", "Search: letter to screen (slowest 5 %)", "ms", 50, 20),
  row("idle.library", "Processor while idle, library", "% of a core", 1, 3),
  row("idle.design", "Processor while idle, design", "% of a core", 1, 3),
  row("idle.hidden", "Processor while hidden", "% of a core", 1, 3),
  row("memory.start", "Memory after 3 projects opened and closed", "MB", null, 150),
  row("memory.growth", "Memory added by 30 more", "MB", 50, 60),
];

const mean = (list) => (list.length ? list.reduce((sum, one) => sum + one, 0) / list.length : null);
const round = (value) => (value === null ? null : value < 10 ? Math.round(value * 10) / 10 : Math.round(value));

function worse({ better, slack }, before, after) {
  const loss = better === "less" ? after - before : before - after;
  return loss > slack && loss > Math.abs(before) * 0.25;
}

/** The table in Markdown, and the rows in which `head` is a clear step back. */
export function compare(values, names) {
  const back = [];
  const missing = [];
  const withBase = Boolean(values.base);
  const lines = [
    withBase ? `| | Target | ${names.base} | ${names.head} | |` : `| | Target | ${names.head} | |`,
    withBase ? "|---|---|---|---|---|" : "|---|---|---|---|",
  ];
  for (const one of ROWS) {
    const after = round(mean(values.head[one.key] ?? []));
    const before = withBase ? round(mean(values.base[one.key] ?? [])) : null;
    const met = one.target === null || after === null ? "" : (one.better === "less" ? after <= one.target : after >= one.target) ? "met" : "not met";
    const isBack = before !== null && after !== null && worse(one, before, after);
    if (isBack) back.push(one.name);
    if (after === null) missing.push(one.name);
    const sign = one.better === "less" ? "≤" : "≥";
    const cells = [one.name, one.target === null ? "" : `${sign} ${one.target} ${one.unit}`];
    if (withBase) cells.push(before === null ? "no number" : `${before} ${one.unit}`);
    cells.push(after === null ? "no number" : `${after} ${one.unit}`, isBack ? "**step back**" : met);
    lines.push(`| ${cells.join(" | ")} |`);
  }
  return { table: lines.join("\n"), back, missing };
}
