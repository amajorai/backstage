// The numbers of several starts of one app for the launch proof. One start
// says little: the first after an install reads everything from disk, and the
// later ones differ from each other. So the first stands apart, and the later
// ones give a middle and a range.

const WINDOW = /^(at most )?(\d+) ms$/;
const MEMORY = /^(\d+) MB private, (\d+) MB working set/;

/** The middle of some numbers: half are below it, half are above it. */
export function middle(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[half]
    : Math.round((sorted[half - 1] + sorted[half]) / 2);
}

/** "middle 1280 ms, from 1190 to 1420 ms, 6 starts" */
function spread(values, unit) {
  if (values.length === 0) {
    return "no number";
  }
  const range = `from ${Math.min(...values)} to ${Math.max(...values)} ${unit}`;
  return `middle ${middle(values)} ${unit}, ${range}, ${values.length} starts`;
}

/**
 * Collects the starts of one run. `add` takes what windowTime and memoryUse
 * print; `print` hands the first start and the spread of the later ones to
 * `measured` and returns every start for the report.
 */
export function launchNumbers() {
  const starts = [];

  const add = (windowText, memoryText) => {
    const window = WINDOW.exec(windowText);
    const memory = MEMORY.exec(memoryText);
    starts.push({
      windowMs: window ? Number(window[2]) : null,
      // The window was there at the first look, so it opened even earlier.
      atMost: Boolean(window?.[1]),
      // 0 MB is what an app that has ended uses.
      privateMb: Number(memory?.[1]) || null,
      workingSetMb: Number(memory?.[2]) || null,
    });
  };

  const print = (measured, memoryLabel) => {
    const [first, ...later] = starts;
    if (!first) {
      return starts;
    }
    const numbers = (key) => later.map((start) => start[key]).filter((value) => value !== null);
    const early = later.filter((start) => start.atMost).length;
    const none = later.filter((start) => start.windowMs === null).length;
    const notes = [
      early > 0 ? `, ${early} of them opened before the first look` : "",
      none > 0 ? `, ${none} more without a window` : "",
    ].join("");
    measured(
      "first start after the install: start to window",
      first.windowMs === null ? "no window" : `${first.atMost ? "at most " : ""}${first.windowMs} ms`
    );
    measured(
      `first start after the install: ${memoryLabel}`,
      first.privateMb === null ? "no number" : `${first.privateMb} MB private, ${first.workingSetMb} MB working set`
    );
    measured("later starts: start to window", `${spread(numbers("windowMs"), "ms")}${notes}`);
    measured(`later starts: ${memoryLabel}, private`, spread(numbers("privateMb"), "MB"));
    measured(`later starts: ${memoryLabel}, working set`, spread(numbers("workingSetMb"), "MB"));
    return starts;
  };

  return { add, print };
}
