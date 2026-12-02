/**
 * Lets queued promise callbacks run until `check` passes, without any timer.
 * Work that a module starts on its own (such as a store that loads from the
 * database when it is imported) only waits on promises in these tests, so a
 * bounded number of microtask turns is enough; past that it is a real hang.
 */
export async function until(check: () => boolean, what: string): Promise<void> {
  for (let turn = 0; turn < 10_000; turn++) {
    if (check()) {
      return;
    }
    await Promise.resolve();
  }
  throw new Error(`never happened: ${what}`);
}
