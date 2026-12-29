/**
 * Runs a job just after the press it answers, so the browser can first show
 * that the press landed. Work done inside the press holds the next frame back,
 * which a slow phone shows as a button that does not react.
 *
 * A plain timer on purpose: Safari still counts what runs in it as part of the
 * press, so a field that takes the focus there opens the keyboard.
 */
export function afterPress(job: () => void): void {
  setTimeout(job, 0);
}
